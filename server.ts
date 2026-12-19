import http from 'node:http';
import path from 'node:path';
import fs from 'node:fs';
import crypto from 'node:crypto';
import * as dotenv from 'dotenv';
import express, { type Request, type Response, type NextFunction } from 'express';
import cors from 'cors';
import helmet from 'helmet';
import rateLimit from 'express-rate-limit';
import { Server as SocketIOServer } from 'socket.io';
import swaggerUi from 'swagger-ui-express';
import { z } from 'zod';
import { and, desc, eq, inArray, isNull, or, sql } from 'drizzle-orm';
import { db } from './src/db/index.ts';
import {
  auditLogs,
  campuses,
  campusPickupPoints,
  deliveryAssignments,
  deliveryLocations,
  eventFoodRequests,
  events,
  foodCategories,
  foodItems,
  groupDealParticipants,
  groupDeals,
  notifications,
  orderItems,
  orders,
  payments,
  restaurantMenus,
  restaurants,
  reviews,
  savedFoods,
  studentProfiles,
  users,
} from './src/db/schema.ts';
import {
  requireAuth,
  optionalAuth,
  requireRoles,
  verifyBearerToken,
  type AuthRequest,
  type DbUser,
} from './src/middleware/auth.ts';
import {
  calculateOrderTotals,
  estimateCampusFeastDemand,
  estimateEtaMinutes,
  evaluateGroupDealStatus,
  haversineDistanceKm,
  rankBudgetBiteItems,
} from './src/lib/domain.ts';
import {
  verifyRazorpaySignature,
  verifyRazorpayWebhookSignature,
} from './src/lib/razorpay.ts';
import {
  buildAllowedOrigins,
  escapeHtmlEmail,
  getCloudinaryConfig,
  getIntegrationStatusReport,
  getRazorpayConfig,
  getResendConfig,
  isOriginAllowed,
  sendResendEmail,
  signCloudinaryUploadParams,
} from './src/lib/integrations.ts';
import { adminAuth } from './src/lib/firebase-admin.ts';
import { askBudgetBiteAI, isGeminiConfigured } from './src/lib/gemini.ts';
import { openApiSpec } from './src/lib/openapi.ts';

dotenv.config();

const PORT = Number(process.env['PORT'] || 3000);
const IS_PROD = process.env['NODE_ENV'] === 'production';

const app = express();
app.set('trust proxy', 1);

const httpServer = http.createServer(app);

// Strict CORS allowlist derived dynamically from APP_URL and CORS_ALLOWED_ORIGINS
const corsOriginCheck = (
  origin: string | undefined,
  callback: (err: Error | null, allow?: boolean) => void,
) => {
  if (isOriginAllowed(origin, buildAllowedOrigins(), IS_PROD)) {
    callback(null, true);
    return;
  }
  callback(new Error('Origin not allowed by CORS'));
};

app.use(
  helmet({
    contentSecurityPolicy: false,
    crossOriginEmbedderPolicy: false,
    frameguard: false,
  }),
);

app.use(
  cors({
    origin: corsOriginCheck,
    credentials: true,
  }),
);

// Preserve raw body strictly for Razorpay webhook HMAC verification
app.use(
  express.json({
    limit: '1mb',
    verify: (req, _res, buf) => {
      if ((req as Request).originalUrl?.startsWith('/api/payments/razorpay/webhook')) {
        (req as Request & { rawBody?: string }).rawBody = buf.toString('utf8');
      }
    },
  }),
);

// Rate limiting
const apiLimiter = rateLimit({
  windowMs: 60 * 1000,
  max: 180,
  standardHeaders: true,
  legacyHeaders: false,
});
app.use('/api', apiLimiter);

const aiLimiter = rateLimit({
  windowMs: 60 * 1000,
  max: 20,
  standardHeaders: true,
  legacyHeaders: false,
});

const authEmailLimiter = rateLimit({
  windowMs: 15 * 60 * 1000,
  max: 5,
  standardHeaders: true,
  legacyHeaders: false,
  message: { error: 'Too many password reset requests. Please try again shortly.' },
});

// Socket.IO setup on same HTTP server
const io = new SocketIOServer(httpServer, {
  cors: {
    origin: corsOriginCheck,
    credentials: true,
  },
});

io.use(async (socket, next) => {
  const token =
    typeof socket.handshake.auth?.token === 'string' ? socket.handshake.auth.token : undefined;
  if (!token) {
    next();
    return;
  }
  try {
    const dbUser = await verifyBearerToken(`Bearer ${token}`);
    if (dbUser) {
      socket.data.user = dbUser;
    }
  } catch (err) {
    console.warn('Socket auth skipped/invalid:', (err as Error).message);
  }
  next();
});

io.on('connection', (socket) => {
  const user = socket.data.user as DbUser | undefined;
  if (user) {
    socket.join(`user:${user.id}`);
    if (user.campusId) socket.join(`campus:${user.campusId}`);
  }

  socket.on('join:campus', (campusId: unknown) => {
    const id = Number(campusId);
    if (Number.isInteger(id) && id > 0) {
      socket.join(`campus:${id}`);
    }
  });

  socket.on('join:order', async (orderId: unknown) => {
    const id = Number(orderId);
    if (!user || !Number.isInteger(id) || id <= 0) return;
    try {
      const [ord] = await db.select().from(orders).where(eq(orders.id, id)).limit(1);
      if (!ord) return;
      const [rest] = await db
        .select()
        .from(restaurants)
        .where(eq(restaurants.id, ord.restaurantId))
        .limit(1);
      const [del] = await db
        .select()
        .from(deliveryAssignments)
        .where(eq(deliveryAssignments.orderId, id))
        .limit(1);
      const authorized =
        ord.userId === user.id ||
        rest?.ownerUserId === user.id ||
        del?.deliveryPartnerId === user.id ||
        user.role === 'campus_admin' ||
        user.role === 'super_admin';
      if (authorized) {
        socket.join(`order:${id}`);
      }
    } catch (err) {
      console.error('join:order check failed:', err);
    }
  });

  socket.on('join:restaurant', async (restaurantId: unknown) => {
    const id = Number(restaurantId);
    if (!user || !Number.isInteger(id) || id <= 0) return;
    try {
      const [rest] = await db.select().from(restaurants).where(eq(restaurants.id, id)).limit(1);
      if (
        rest &&
        (rest.ownerUserId === user.id ||
          user.role === 'campus_admin' ||
          user.role === 'super_admin')
      ) {
        socket.join(`restaurant:${id}`);
      }
    } catch (err) {
      console.error('join:restaurant check failed:', err);
    }
  });

  socket.on('delivery:gps_update', async (payload: unknown) => {
    if (!user) return;
    const schema = z.object({
      orderId: z.number().int().positive(),
      latitude: z.number().min(-90).max(90),
      longitude: z.number().min(-180).max(180),
      accuracyMeters: z.number().min(0).max(5000).optional(),
      heading: z.number().min(0).max(360).optional(),
    });
    const parsed = schema.safeParse(payload);
    if (!parsed.success) return;

    try {
      const result = await persistAndBroadcastGps(user, parsed.data);
      socket.emit('delivery:gps_ack', result);
    } catch (err) {
      socket.emit('delivery:gps_error', { error: (err as Error).message });
    }
  });
});

// Helper: persist audit log
async function logAudit(
  actorUserId: number | null,
  action: string,
  entityType: string,
  entityId: string | number,
  details: Record<string, unknown> = {},
) {
  try {
    await db.insert(auditLogs).values({
      actorUserId,
      action,
      entityType,
      entityId: String(entityId),
      details,
    });
  } catch (err) {
    console.error('Audit log insert failed:', err);
  }
}

// Helper: create & emit notification
async function notifyUser(
  userId: number,
  title: string,
  body: string,
  type: string,
  linkPath?: string,
) {
  try {
    const [note] = await db
      .insert(notifications)
      .values({ userId, title, body, type, linkPath: linkPath ?? null })
      .returning();
    io.to(`user:${userId}`).emit('notification:new', note);
    return note;
  } catch (err) {
    console.error('Notification insert failed:', err);
    return null;
  }
}

// Helper: persist verified real GPS update & broadcast
async function persistAndBroadcastGps(
  user: DbUser,
  data: {
    orderId: number;
    latitude: number;
    longitude: number;
    accuracyMeters?: number;
    heading?: number;
  },
) {
  const [ord] = await db.select().from(orders).where(eq(orders.id, data.orderId)).limit(1);
  if (!ord) throw new Error('Order not found');
  if (ord.status === 'delivered' || ord.status === 'cancelled') {
    throw new Error('Location sharing is disabled after order completion');
  }

  const [assignment] = await db
    .select()
    .from(deliveryAssignments)
    .where(eq(deliveryAssignments.orderId, data.orderId))
    .limit(1);

  const isAssignedPartner =
    assignment?.deliveryPartnerId === user.id || user.role === 'super_admin';
  if (!isAssignedPartner) {
    throw new Error('Forbidden: Only the assigned delivery partner can share GPS for this order');
  }

  const [loc] = await db
    .insert(deliveryLocations)
    .values({
      orderId: data.orderId,
      deliveryPartnerId: user.id,
      latitude: data.latitude,
      longitude: data.longitude,
      accuracyMeters: data.accuracyMeters ?? null,
      heading: data.heading ?? null,
    })
    .returning();

  await db
    .update(deliveryAssignments)
    .set({ isSharingLocation: true, updatedAt: new Date() })
    .where(eq(deliveryAssignments.orderId, data.orderId));

  let distanceKm: number | null = null;
  let etaMinutes: number | null = null;
  if (ord.pickupPointId) {
    const [pickup] = await db
      .select()
      .from(campusPickupPoints)
      .where(eq(campusPickupPoints.id, ord.pickupPointId))
      .limit(1);
    if (pickup) {
      distanceKm = Number(
        haversineDistanceKm(data.latitude, data.longitude, pickup.latitude, pickup.longitude).toFixed(2),
      );
      etaMinutes = estimateEtaMinutes(distanceKm);
    }
  }

  const broadcast = {
    orderId: data.orderId,
    latitude: loc.latitude,
    longitude: loc.longitude,
    accuracyMeters: loc.accuracyMeters,
    heading: loc.heading,
    recordedAt: loc.recordedAt,
    distanceKm,
    etaMinutes,
  };

  io.to(`order:${data.orderId}`).emit('delivery:location', broadcast);
  return broadcast;
}

// Swagger / OpenAPI Documentation
app.get('/api/openapi.json', (_req, res) => {
  res.json(openApiSpec);
});
app.use('/api/docs', swaggerUi.serve, swaggerUi.setup(openApiSpec));

// Health check (no startup DB probe; no secret values ever returned)
app.get('/api/health', async (_req, res) => {
  const rzp = getRazorpayConfig();
  const resend = getResendConfig();
  const cloud = getCloudinaryConfig();
  res.json({
    status: 'ok',
    service: 'CampusSphere API',
    timestamp: new Date().toISOString(),
    integrations: {
      geminiConfigured: isGeminiConfigured(),
      razorpayConfigured: rzp.configured,
      razorpayMode: rzp.mode,
      resendConfigured: resend.configured,
      emailConfigured: resend.configured,
      cloudinaryConfigured: cloud.configured,
    },
  });
});

// Public catalog endpoint
app.get('/api/catalog', optionalAuth, async (req: AuthRequest, res) => {
  try {
    const campusFilter = req.query['campusId'] ? Number(req.query['campusId']) : undefined;
    const [campusList, pickupList, categoryList, restaurantList, itemList] = await Promise.all([
      db.select().from(campuses).orderBy(campuses.id),
      db
        .select()
        .from(campusPickupPoints)
        .where(eq(campusPickupPoints.isActive, true))
        .orderBy(campusPickupPoints.id),
      db.select().from(foodCategories).orderBy(foodCategories.sortOrder),
      db
        .select()
        .from(restaurants)
        .where(eq(restaurants.approvalStatus, 'approved'))
        .orderBy(desc(restaurants.rating)),
      db.select().from(foodItems).orderBy(foodItems.id),
    ]);

    const filteredRestaurants = campusFilter
      ? restaurantList.filter((r) => r.campusId === campusFilter)
      : restaurantList;
    const restMap = new Map(restaurantList.map((r) => [r.id, r]));
    const catMap = new Map(categoryList.map((c) => [c.id, c]));

    const enrichedItems = itemList
      .filter((item) => {
        const rest = restMap.get(item.restaurantId);
        if (!rest) return false;
        if (campusFilter && rest.campusId !== campusFilter) return false;
        return true;
      })
      .map((item) => ({
        ...item,
        effectivePrice: item.discountedPrice ?? item.price,
        restaurantName: restMap.get(item.restaurantId)?.name ?? 'Campus Kitchen',
        restaurantIsOpen: restMap.get(item.restaurantId)?.isOpen ?? false,
        restaurantCampusId: restMap.get(item.restaurantId)?.campusId ?? null,
        categoryName: catMap.get(item.categoryId)?.name ?? 'Other',
      }));

    res.json({
      campuses: campusList,
      pickupPoints: campusFilter
        ? pickupList.filter((p) => p.campusId === campusFilter)
        : pickupList,
      categories: categoryList,
      restaurants: filteredRestaurants,
      foodItems: enrichedItems,
      integrations: {
        geminiConfigured: isGeminiConfigured(),
        razorpayConfigured: getRazorpayConfig().configured,
        razorpayMode: getRazorpayConfig().mode,
        resendConfigured: getResendConfig().configured,
        emailConfigured: getResendConfig().configured,
        cloudinaryConfigured: getCloudinaryConfig().configured,
      },
    });
  } catch (error) {
    console.error('Catalog fetch error:', error);
    res.status(500).json({ error: 'Unable to load campus catalog right now.' });
  }
});

// Auth & Profile
app.get('/api/auth/me', requireAuth, async (req: AuthRequest, res) => {
  try {
    const user = req.dbUser!;
    const [profile] = await db
      .select()
      .from(studentProfiles)
      .where(eq(studentProfiles.userId, user.id))
      .limit(1);
    const ownedRestaurants = await db
      .select()
      .from(restaurants)
      .where(eq(restaurants.ownerUserId, user.id));
    const savedRows = await db
      .select({ foodItemId: savedFoods.foodItemId })
      .from(savedFoods)
      .where(eq(savedFoods.userId, user.id));
    const unreadRows = await db
      .select({ count: sql<number>`count(*)::int` })
      .from(notifications)
      .where(and(eq(notifications.userId, user.id), eq(notifications.isRead, false)));

    res.json({
      user,
      studentProfile: profile ?? null,
      ownedRestaurants,
      savedFoodIds: savedRows.map((s) => s.foodItemId),
      unreadNotifications: unreadRows[0]?.count ?? 0,
    });
  } catch (error) {
    console.error('auth/me error:', error);
    res.status(500).json({ error: 'Failed to load profile' });
  }
});

app.put('/api/auth/profile', requireAuth, async (req: AuthRequest, res) => {
  const schema = z.object({
    fullName: z.string().min(2).max(120),
    phone: z.string().max(24).optional().nullable(),
    campusId: z.number().int().positive().optional(),
    collegeName: z.string().min(2).max(160),
    department: z.string().min(2).max(120),
    yearOfStudy: z.number().int().min(1).max(6),
    monthlyFoodBudget: z.number().int().min(500).max(100000),
    dietaryPreference: z.enum(['all', 'veg', 'non_veg', 'vegan', 'jain']),
    savedAddress: z.string().max(300).optional().nullable(),
    preferredPickupPointId: z.number().int().positive().optional().nullable(),
  });
  const parsed = schema.safeParse(req.body);
  if (!parsed.success) {
    res.status(400).json({ error: 'Invalid profile details', details: parsed.error.flatten() });
    return;
  }

  try {
    const user = req.dbUser!;
    const data = parsed.data;
    const [updatedUser] = await db
      .update(users)
      .set({
        fullName: data.fullName,
        phone: data.phone ?? null,
        campusId: data.campusId ?? user.campusId,
        updatedAt: new Date(),
      })
      .where(eq(users.id, user.id))
      .returning();

    const [studentProfile] = await db
      .insert(studentProfiles)
      .values({
        userId: user.id,
        collegeName: data.collegeName,
        department: data.department,
        yearOfStudy: data.yearOfStudy,
        monthlyFoodBudget: data.monthlyFoodBudget,
        dietaryPreference: data.dietaryPreference,
        savedAddress: data.savedAddress ?? null,
        preferredPickupPointId: data.preferredPickupPointId ?? null,
      })
      .onConflictDoUpdate({
        target: studentProfiles.userId,
        set: {
          collegeName: data.collegeName,
          department: data.department,
          yearOfStudy: data.yearOfStudy,
          monthlyFoodBudget: data.monthlyFoodBudget,
          dietaryPreference: data.dietaryPreference,
          savedAddress: data.savedAddress ?? null,
          preferredPickupPointId: data.preferredPickupPointId ?? null,
          updatedAt: new Date(),
        },
      })
      .returning();

    res.json({ user: updatedUser, studentProfile });
  } catch (error) {
    console.error('Update profile failed:', error);
    res.status(500).json({ error: 'Failed to update profile' });
  }
});

// Self-service partner onboarding request (student -> restaurant_partner or delivery_partner)
app.post('/api/auth/request-role', requireAuth, async (req: AuthRequest, res) => {
  const schema = z.object({
    role: z.enum(['student', 'restaurant_partner', 'delivery_partner']),
  });
  const parsed = schema.safeParse(req.body);
  if (!parsed.success) {
    res.status(400).json({ error: 'Invalid role selection' });
    return;
  }
  const user = req.dbUser!;
  // Prevent self-demotion of super_admin or campus_admin, and never allow self-escalation to admin roles
  if (user.role === 'super_admin' || user.role === 'campus_admin') {
    res.json({ user, message: 'Admin role preserved.' });
    return;
  }
  try {
    const [updated] = await db
      .update(users)
      .set({ role: parsed.data.role, updatedAt: new Date() })
      .where(eq(users.id, user.id))
      .returning();
    await logAudit(user.id, 'role.self_switch', 'user', user.id, { role: parsed.data.role });
    res.json({ user: updated });
  } catch (error) {
    console.error('Role update failed:', error);
    res.status(500).json({ error: 'Failed to update workspace role' });
  }
});

// BudgetBite AI Recommendations
app.post('/api/budgetbite/recommend', aiLimiter, optionalAuth, async (req: AuthRequest, res) => {
  const schema = z.object({
    budget: z.number().min(20).max(5000).default(150),
    dietaryType: z.enum(['all', 'veg', 'non_veg', 'vegan', 'jain']).default('all'),
    categoryId: z.number().int().positive().optional().nullable(),
    sortBy: z.enum(['recommended', 'price', 'rating', 'eta']).default('recommended'),
    onlyAvailable: z.boolean().default(true),
    campusId: z.number().int().positive().optional(),
    query: z.string().max(400).optional(),
    useAi: z.boolean().default(false),
  });
  const parsed = schema.safeParse(req.body);
  if (!parsed.success) {
    res.status(400).json({ error: 'Invalid BudgetBite search parameters' });
    return;
  }

  try {
    const opts = parsed.data;
    const [restRows, catRows, itemRows] = await Promise.all([
      db.select().from(restaurants).where(eq(restaurants.approvalStatus, 'approved')),
      db.select().from(foodCategories),
      db.select().from(foodItems),
    ]);
    const restMap = new Map(restRows.map((r) => [r.id, r]));
    const catMap = new Map(catRows.map((c) => [c.id, c]));

    const candidates = itemRows
      .filter((i) => {
        const rest = restMap.get(i.restaurantId);
        if (!rest) return false;
        if (opts.campusId && rest.campusId !== opts.campusId) return false;
        if (opts.categoryId && i.categoryId !== opts.categoryId) return false;
        if (opts.onlyAvailable && (!i.isAvailable || !rest.isOpen)) return false;
        return true;
      })
      .map((i) => ({
        ...i,
        restaurantName: restMap.get(i.restaurantId)?.name ?? 'Campus Kitchen',
        categoryName: catMap.get(i.categoryId)?.name ?? 'Other',
      }));

    const ranked = rankBudgetBiteItems(candidates, {
      budget: opts.budget,
      dietaryType: opts.dietaryType,
      sortBy: opts.sortBy,
    });

    if (opts.useAi && opts.query && opts.query.trim().length > 2) {
      if (!isGeminiConfigured()) {
        res.status(200).json({
          engine: 'rule-based',
          aiUnavailableReason:
            'Conversational AI key is not configured on the server; showing transparent rule-based rankings from live menu data.',
          summary: `Found ${ranked.length} real menu options within ₹${opts.budget} matching your filters.`,
          items: ranked,
          aiRationale: {},
        });
        return;
      }
      try {
        const aiResult = await askBudgetBiteAI({
          query: opts.query,
          budget: opts.budget,
          dietaryType: opts.dietaryType,
          items: candidates,
        });
        const rationaleMap: Record<number, string> = {};
        for (const r of aiResult.rationale) rationaleMap[r.id] = r.reason;
        const aiOrder = new Map(aiResult.recommendedIds.map((id, idx) => [id, idx]));
        const sortedByAi = [...candidates]
          .filter((c) => aiOrder.has(c.id))
          .sort((a, b) => (aiOrder.get(a.id) ?? 99) - (aiOrder.get(b.id) ?? 99))
          .map((c) => ({
            ...c,
            effectivePrice: c.discountedPrice ?? c.price,
            savings: Math.max(0, c.price - (c.discountedPrice ?? c.price)),
            matchScore: 100 - (aiOrder.get(c.id) ?? 0) * 5,
          }));
        res.json({
          engine: 'gemini-grounded',
          summary: aiResult.summary,
          items: sortedByAi.length > 0 ? sortedByAi : ranked,
          aiRationale: rationaleMap,
        });
        return;
      } catch (err) {
        console.error('Gemini BudgetBite error:', err);
        res.status(502).json({
          error: 'BudgetBite AI request failed. Please try again or switch to rule-based filters.',
        });
        return;
      }
    }

    res.json({
      engine: 'rule-based',
      summary: `Showing ${ranked.length} menu ${ranked.length === 1 ? 'item' : 'items'} within ₹${opts.budget} ranked by value, rating, and preparation speed.`,
      items: ranked,
      aiRationale: {},
    });
  } catch (error) {
    console.error('BudgetBite recommendation error:', error);
    res.status(500).json({ error: 'Unable to compute recommendations' });
  }
});

// Saved Foods
app.post('/api/saved-foods/:foodItemId/toggle', requireAuth, async (req: AuthRequest, res) => {
  const foodItemId = Number(req.params['foodItemId']);
  if (!Number.isInteger(foodItemId) || foodItemId <= 0) {
    res.status(400).json({ error: 'Invalid food item ID' });
    return;
  }
  try {
    const userId = req.dbUser!.id;
    const existing = await db
      .select()
      .from(savedFoods)
      .where(and(eq(savedFoods.userId, userId), eq(savedFoods.foodItemId, foodItemId)))
      .limit(1);
    if (existing[0]) {
      await db.delete(savedFoods).where(eq(savedFoods.id, existing[0].id));
      res.json({ saved: false, foodItemId });
    } else {
      await db.insert(savedFoods).values({ userId, foodItemId });
      res.json({ saved: true, foodItemId });
    }
  } catch (error) {
    console.error('Toggle saved food failed:', error);
    res.status(500).json({ error: 'Failed to update saved meals' });
  }
});

// CrowdCrave Group Deals
app.get('/api/group-deals', optionalAuth, async (req: AuthRequest, res) => {
  try {
    const campusFilter = req.query['campusId'] ? Number(req.query['campusId']) : undefined;
    const rows = campusFilter
      ? await db
          .select()
          .from(groupDeals)
          .where(eq(groupDeals.campusId, campusFilter))
          .orderBy(desc(groupDeals.createdAt))
      : await db.select().from(groupDeals).orderBy(desc(groupDeals.createdAt));

    const restRows = await db.select().from(restaurants);
    const restMap = new Map(restRows.map((r) => [r.id, r]));

    const userJoinedSet = new Set<number>();
    if (req.dbUser) {
      const joined = await db
        .select({ groupDealId: groupDealParticipants.groupDealId })
        .from(groupDealParticipants)
        .where(eq(groupDealParticipants.userId, req.dbUser.id));
      for (const j of joined) userJoinedSet.add(j.groupDealId);
    }

    const now = new Date();
    const enriched = await Promise.all(
      rows.map(async (deal) => {
        const evaluated = evaluateGroupDealStatus({
          currentParticipants: deal.currentParticipants,
          minParticipants: deal.minParticipants,
          restaurantApproved: deal.restaurantApproved,
          expiresAt: deal.expiresAt,
          currentStatus: deal.status,
          now,
        });
        if (evaluated !== deal.status && evaluated === 'expired') {
          await db
            .update(groupDeals)
            .set({ status: 'expired', updatedAt: now })
            .where(eq(groupDeals.id, deal.id));
        }
        const rest = restMap.get(deal.restaurantId);
        return {
          ...deal,
          status: evaluated,
          restaurantName: rest?.name ?? 'Campus Partner',
          restaurantImage: rest?.imageUrl ?? null,
          hasJoined: userJoinedSet.has(deal.id),
          discountedPrice: deal.restaurantApproved
            ? Math.round(deal.originalPrice * (1 - deal.discountPercent / 100))
            : null,
        };
      }),
    );

    res.json({ deals: enriched });
  } catch (error) {
    console.error('Fetch group deals failed:', error);
    res.status(500).json({ error: 'Failed to load group deals' });
  }
});

app.post('/api/group-deals', requireAuth, async (req: AuthRequest, res) => {
  const schema = z.object({
    restaurantId: z.number().int().positive(),
    foodItemId: z.number().int().positive().optional().nullable(),
    title: z.string().min(4).max(120),
    description: z.string().min(6).max(400),
    discountPercent: z.number().int().min(5).max(50),
    minParticipants: z.number().int().min(2).max(100),
    expiresInHours: z.number().min(1).max(168).default(24),
  });
  const parsed = schema.safeParse(req.body);
  if (!parsed.success) {
    res.status(400).json({ error: 'Invalid group deal request', details: parsed.error.flatten() });
    return;
  }

  try {
    const user = req.dbUser!;
    const [rest] = await db
      .select()
      .from(restaurants)
      .where(eq(restaurants.id, parsed.data.restaurantId))
      .limit(1);
    if (!rest) {
      res.status(404).json({ error: 'Restaurant not found' });
      return;
    }

    let originalPrice = 120;
    if (parsed.data.foodItemId) {
      const [item] = await db
        .select()
        .from(foodItems)
        .where(
          and(
            eq(foodItems.id, parsed.data.foodItemId),
            eq(foodItems.restaurantId, rest.id),
          ),
        )
        .limit(1);
      if (!item) {
        res.status(404).json({ error: 'Referenced menu item not found at this restaurant' });
        return;
      }
      originalPrice = item.price;
    }

    const isOwnerOrAdmin =
      rest.ownerUserId === user.id || user.role === 'super_admin' || user.role === 'campus_admin';
    const expiresAt = new Date(Date.now() + parsed.data.expiresInHours * 3600 * 1000);
    const inviteCode = `CC-${crypto.randomBytes(3).toString('hex').toUpperCase()}`;

    const [created] = await db
      .insert(groupDeals)
      .values({
        campusId: rest.campusId,
        restaurantId: rest.id,
        foodItemId: parsed.data.foodItemId ?? null,
        createdByUserId: user.id,
        title: parsed.data.title,
        description: parsed.data.description,
        discountPercent: parsed.data.discountPercent,
        minParticipants: parsed.data.minParticipants,
        currentParticipants: 1,
        originalPrice,
        status: isOwnerOrAdmin ? 'active' : 'requested',
        restaurantApproved: isOwnerOrAdmin,
        inviteCode,
        expiresAt,
      })
      .returning();

    await db
      .insert(groupDealParticipants)
      .values({ groupDealId: created.id, userId: user.id })
      .onConflictDoNothing();

    if (rest.ownerUserId && rest.ownerUserId !== user.id) {
      await notifyUser(
        rest.ownerUserId,
        'New CrowdCrave request',
        `${user.fullName} proposed "${created.title}" (${created.discountPercent}% off for ${created.minParticipants}+ students).`,
        'group_deal',
        '/partner',
      );
    }

    io.to(`campus:${created.campusId}`).emit('deal:created', {
      ...created,
      restaurantName: rest.name,
    });
    res.status(201).json({ deal: created });
  } catch (error) {
    console.error('Create group deal error:', error);
    res.status(500).json({ error: 'Failed to create group deal' });
  }
});

app.post(
  '/api/group-deals/:id/approve',
  requireAuth,
  requireRoles('restaurant_partner', 'campus_admin', 'super_admin'),
  async (req: AuthRequest, res) => {
    const id = Number(req.params['id']);
    if (!Number.isInteger(id) || id <= 0) {
      res.status(400).json({ error: 'Invalid deal ID' });
      return;
    }
    try {
      const [deal] = await db.select().from(groupDeals).where(eq(groupDeals.id, id)).limit(1);
      if (!deal) {
        res.status(404).json({ error: 'Group deal not found' });
        return;
      }
      const [rest] = await db
        .select()
        .from(restaurants)
        .where(eq(restaurants.id, deal.restaurantId))
        .limit(1);
      if (
        req.dbUser!.role === 'restaurant_partner' &&
        rest?.ownerUserId !== req.dbUser!.id
      ) {
        res.status(403).json({ error: 'Only this restaurant owner can approve this deal' });
        return;
      }
      const nextStatus = evaluateGroupDealStatus({
        currentParticipants: deal.currentParticipants,
        minParticipants: deal.minParticipants,
        restaurantApproved: true,
        expiresAt: deal.expiresAt,
        currentStatus: deal.status,
      });
      const [updated] = await db
        .update(groupDeals)
        .set({ restaurantApproved: true, status: nextStatus, updatedAt: new Date() })
        .where(eq(groupDeals.id, id))
        .returning();

      await logAudit(req.dbUser!.id, 'group_deal.approved', 'group_deal', id, {
        status: nextStatus,
      });
      io.to(`campus:${updated.campusId}`).emit('deal:updated', updated);
      res.json({ deal: updated });
    } catch (error) {
      console.error('Approve deal error:', error);
      res.status(500).json({ error: 'Failed to approve deal' });
    }
  },
);

app.post('/api/group-deals/:id/join', requireAuth, async (req: AuthRequest, res) => {
  const id = Number(req.params['id']);
  if (!Number.isInteger(id) || id <= 0) {
    res.status(400).json({ error: 'Invalid deal ID' });
    return;
  }
  try {
    const userId = req.dbUser!.id;
    const [deal] = await db.select().from(groupDeals).where(eq(groupDeals.id, id)).limit(1);
    if (!deal) {
      res.status(404).json({ error: 'Group deal not found' });
      return;
    }
    if (deal.status === 'cancelled' || deal.expiresAt.getTime() <= Date.now()) {
      res.status(409).json({ error: 'This group deal is no longer accepting participants.' });
      return;
    }

    const existing = await db
      .select()
      .from(groupDealParticipants)
      .where(
        and(eq(groupDealParticipants.groupDealId, id), eq(groupDealParticipants.userId, userId)),
      )
      .limit(1);
    if (existing[0]) {
      res.status(409).json({ error: 'You have already joined this group deal.' });
      return;
    }

    await db.insert(groupDealParticipants).values({ groupDealId: id, userId });
    const countRows = await db
      .select({ count: sql<number>`count(*)::int` })
      .from(groupDealParticipants)
      .where(eq(groupDealParticipants.groupDealId, id));
    const currentParticipants = countRows[0]?.count ?? deal.currentParticipants + 1;
    const nextStatus = evaluateGroupDealStatus({
      currentParticipants,
      minParticipants: deal.minParticipants,
      restaurantApproved: deal.restaurantApproved,
      expiresAt: deal.expiresAt,
      currentStatus: deal.status,
    });

    const [updated] = await db
      .update(groupDeals)
      .set({ currentParticipants, status: nextStatus, updatedAt: new Date() })
      .where(eq(groupDeals.id, id))
      .returning();

    if (nextStatus === 'threshold_reached' && deal.status !== 'threshold_reached') {
      const participants = await db
        .select({ userId: groupDealParticipants.userId })
        .from(groupDealParticipants)
        .where(eq(groupDealParticipants.groupDealId, id));
      for (const p of participants) {
        await notifyUser(
          p.userId,
          'CrowdCrave discount unlocked',
          `"${updated.title}" reached ${updated.currentParticipants} participants! ${updated.discountPercent}% off is now active for your individual order.`,
          'group_deal',
          '/crowdcrave',
        );
      }
      io.to(`campus:${updated.campusId}`).emit('deal:threshold_reached', updated);
    }

    io.to(`campus:${updated.campusId}`).emit('deal:updated', updated);
    res.json({ deal: updated });
  } catch (error) {
    console.error('Join deal error:', error);
    res.status(500).json({ error: 'Failed to join group deal' });
  }
});

app.post('/api/group-deals/:id/leave', requireAuth, async (req: AuthRequest, res) => {
  const id = Number(req.params['id']);
  if (!Number.isInteger(id) || id <= 0) {
    res.status(400).json({ error: 'Invalid deal ID' });
    return;
  }
  try {
    const userId = req.dbUser!.id;
    const [deal] = await db.select().from(groupDeals).where(eq(groupDeals.id, id)).limit(1);
    if (!deal) {
      res.status(404).json({ error: 'Group deal not found' });
      return;
    }
    await db
      .delete(groupDealParticipants)
      .where(
        and(eq(groupDealParticipants.groupDealId, id), eq(groupDealParticipants.userId, userId)),
      );
    const countRows = await db
      .select({ count: sql<number>`count(*)::int` })
      .from(groupDealParticipants)
      .where(eq(groupDealParticipants.groupDealId, id));
    const currentParticipants = countRows[0]?.count ?? 0;
    const nextStatus = evaluateGroupDealStatus({
      currentParticipants,
      minParticipants: deal.minParticipants,
      restaurantApproved: deal.restaurantApproved,
      expiresAt: deal.expiresAt,
      currentStatus: deal.status,
    });
    const [updated] = await db
      .update(groupDeals)
      .set({ currentParticipants, status: nextStatus, updatedAt: new Date() })
      .where(eq(groupDeals.id, id))
      .returning();
    io.to(`campus:${updated.campusId}`).emit('deal:updated', updated);
    res.json({ deal: updated });
  } catch (error) {
    console.error('Leave deal error:', error);
    res.status(500).json({ error: 'Failed to leave group deal' });
  }
});

app.post('/api/group-deals/:id/cancel', requireAuth, async (req: AuthRequest, res) => {
  const id = Number(req.params['id']);
  try {
    const [deal] = await db.select().from(groupDeals).where(eq(groupDeals.id, id)).limit(1);
    if (!deal) {
      res.status(404).json({ error: 'Deal not found' });
      return;
    }
    const [rest] = await db
      .select()
      .from(restaurants)
      .where(eq(restaurants.id, deal.restaurantId))
      .limit(1);
    const allowed =
      deal.createdByUserId === req.dbUser!.id ||
      rest?.ownerUserId === req.dbUser!.id ||
      req.dbUser!.role === 'campus_admin' ||
      req.dbUser!.role === 'super_admin';
    if (!allowed) {
      res.status(403).json({ error: 'Forbidden' });
      return;
    }
    const [updated] = await db
      .update(groupDeals)
      .set({ status: 'cancelled', updatedAt: new Date() })
      .where(eq(groupDeals.id, id))
      .returning();
    io.to(`campus:${updated.campusId}`).emit('deal:updated', updated);
    res.json({ deal: updated });
  } catch (error) {
    console.error('Cancel deal failed:', error);
    res.status(500).json({ error: 'Failed to cancel deal' });
  }
});

// Orders & CampusPods
app.get('/api/orders', requireAuth, async (req: AuthRequest, res) => {
  try {
    const user = req.dbUser!;
    const scope = String(req.query['scope'] || 'mine');

    let orderRows: Array<typeof orders.$inferSelect> = [];
    if (
      scope === 'all' &&
      (user.role === 'campus_admin' || user.role === 'super_admin')
    ) {
      orderRows = await db.select().from(orders).orderBy(desc(orders.createdAt)).limit(100);
    } else if (scope === 'restaurant' && (user.role === 'restaurant_partner' || user.role === 'super_admin')) {
      const myRests =
        user.role === 'super_admin'
          ? await db.select().from(restaurants)
          : await db.select().from(restaurants).where(eq(restaurants.ownerUserId, user.id));
      const restIds = myRests.map((r) => r.id);
      orderRows =
        restIds.length > 0
          ? await db
              .select()
              .from(orders)
              .where(inArray(orders.restaurantId, restIds))
              .orderBy(desc(orders.createdAt))
              .limit(100)
          : [];
    } else {
      orderRows = await db
        .select()
        .from(orders)
        .where(eq(orders.userId, user.id))
        .orderBy(desc(orders.createdAt))
        .limit(100);
    }

    if (orderRows.length === 0) {
      res.json({ orders: [] });
      return;
    }

    const orderIds = orderRows.map((o) => o.id);
    const [itemRows, restRows, pickupRows, paymentRows, deliveryRows] = await Promise.all([
      db.select().from(orderItems).where(inArray(orderItems.orderId, orderIds)),
      db.select().from(restaurants),
      db.select().from(campusPickupPoints),
      db.select().from(payments).where(inArray(payments.orderId, orderIds)),
      db.select().from(deliveryAssignments).where(inArray(deliveryAssignments.orderId, orderIds)),
    ]);

    const restMap = new Map(restRows.map((r) => [r.id, r]));
    const pickupMap = new Map(pickupRows.map((p) => [p.id, p]));
    const paymentMap = new Map(paymentRows.map((p) => [p.orderId, p]));
    const deliveryMap = new Map(deliveryRows.map((d) => [d.orderId, d]));

    const latestLocations = new Map<number, typeof deliveryLocations.$inferSelect>();
    for (const oId of orderIds) {
      const [loc] = await db
        .select()
        .from(deliveryLocations)
        .where(eq(deliveryLocations.orderId, oId))
        .orderBy(desc(deliveryLocations.recordedAt))
        .limit(1);
      if (loc) latestLocations.set(oId, loc);
    }

    const enriched = orderRows.map((ord) => ({
      ...ord,
      restaurantName: restMap.get(ord.restaurantId)?.name ?? 'Campus Kitchen',
      pickupPoint: ord.pickupPointId ? (pickupMap.get(ord.pickupPointId) ?? null) : null,
      items: itemRows.filter((i) => i.orderId === ord.id),
      payment: paymentMap.get(ord.id) ?? null,
      delivery: deliveryMap.get(ord.id) ?? null,
      latestLocation: latestLocations.get(ord.id) ?? null,
    }));

    res.json({ orders: enriched });
  } catch (error) {
    console.error('Orders fetch error:', error);
    res.status(500).json({ error: 'Failed to load orders' });
  }
});

app.post('/api/orders', requireAuth, async (req: AuthRequest, res) => {
  const schema = z.object({
    restaurantId: z.number().int().positive(),
    pickupPointId: z.number().int().positive().optional().nullable(),
    groupDealId: z.number().int().positive().optional().nullable(),
    notes: z.string().max(300).optional().nullable(),
    items: z
      .array(
        z.object({
          foodItemId: z.number().int().positive(),
          quantity: z.number().int().min(1).max(30),
        }),
      )
      .min(1),
  });
  const parsed = schema.safeParse(req.body);
  if (!parsed.success) {
    res.status(400).json({ error: 'Invalid order payload', details: parsed.error.flatten() });
    return;
  }

  try {
    const user = req.dbUser!;
    const [rest] = await db
      .select()
      .from(restaurants)
      .where(and(eq(restaurants.id, parsed.data.restaurantId), eq(restaurants.approvalStatus, 'approved')))
      .limit(1);
    if (!rest) {
      res.status(404).json({ error: 'Restaurant not found or not yet approved' });
      return;
    }

    const foodIds = parsed.data.items.map((i) => i.foodItemId);
    const dbItems = await db
      .select()
      .from(foodItems)
      .where(and(inArray(foodItems.id, foodIds), eq(foodItems.restaurantId, rest.id)));
    const itemMap = new Map(dbItems.map((i) => [i.id, i]));

    const resolvedLines: Array<{
      foodItemId: number;
      itemName: string;
      unitPrice: number;
      quantity: number;
      lineTotal: number;
    }> = [];

    for (const line of parsed.data.items) {
      const dbItem = itemMap.get(line.foodItemId);
      if (!dbItem || !dbItem.isAvailable) {
        res.status(400).json({ error: `Item ${line.foodItemId} is unavailable at this restaurant` });
        return;
      }
      const unitPrice = dbItem.discountedPrice ?? dbItem.price;
      resolvedLines.push({
        foodItemId: dbItem.id,
        itemName: dbItem.name,
        unitPrice,
        quantity: line.quantity,
        lineTotal: unitPrice * line.quantity,
      });
    }

    // Verify CrowdCrave discount ONLY if restaurant approved AND threshold reached AND user joined
    let discountPercent = 0;
    let verifiedDealId: number | null = null;
    if (parsed.data.groupDealId) {
      const [deal] = await db
        .select()
        .from(groupDeals)
        .where(eq(groupDeals.id, parsed.data.groupDealId))
        .limit(1);
      if (
        deal &&
        deal.restaurantId === rest.id &&
        deal.restaurantApproved &&
        deal.status === 'threshold_reached' &&
        deal.expiresAt.getTime() > Date.now()
      ) {
        const [participation] = await db
          .select()
          .from(groupDealParticipants)
          .where(
            and(
              eq(groupDealParticipants.groupDealId, deal.id),
              eq(groupDealParticipants.userId, user.id),
            ),
          )
          .limit(1);
        if (participation) {
          discountPercent = deal.discountPercent;
          verifiedDealId = deal.id;
        }
      }
    }

    const totals = calculateOrderTotals(resolvedLines, discountPercent, Boolean(parsed.data.pickupPointId));
    const orderCode = `CS-${Date.now().toString(36).toUpperCase().slice(-5)}-${crypto
      .randomBytes(2)
      .toString('hex')
      .toUpperCase()}`;

    const [created] = await db
      .insert(orders)
      .values({
        orderCode,
        userId: user.id,
        restaurantId: rest.id,
        campusId: rest.campusId,
        pickupPointId: parsed.data.pickupPointId ?? null,
        groupDealId: verifiedDealId,
        status: 'pending',
        paymentStatus: 'unpaid',
        subtotal: totals.subtotal,
        discountAmount: totals.discountAmount,
        taxAmount: totals.taxAmount,
        deliveryFee: totals.deliveryFee,
        totalAmount: totals.totalAmount,
        notes: parsed.data.notes ?? null,
        estimatedReadyAt: new Date(Date.now() + rest.avgPrepMins * 60 * 1000),
      })
      .returning();

    await db.insert(orderItems).values(
      resolvedLines.map((l) => ({
        orderId: created.id,
        ...l,
      })),
    );

    await db.insert(payments).values({
      orderId: created.id,
      userId: user.id,
      provider: 'razorpay',
      amountPaise: created.totalAmount * 100,
      currency: 'INR',
      status: 'unpaid',
    });

    if (verifiedDealId) {
      await db
        .update(groupDealParticipants)
        .set({ hasOrdered: true })
        .where(
          and(
            eq(groupDealParticipants.groupDealId, verifiedDealId),
            eq(groupDealParticipants.userId, user.id),
          ),
        );
    }

    await notifyUser(
      user.id,
      `Order ${created.orderCode} placed`,
      `Sent to ${rest.name}. Total ₹${created.totalAmount}. Complete payment to confirm checkout.`,
      'order',
      '/orders',
    );
    if (rest.ownerUserId) {
      await notifyUser(
        rest.ownerUserId,
        `New incoming order ${created.orderCode}`,
        `${resolvedLines.reduce((a, b) => a + b.quantity, 0)} items · ₹${created.totalAmount}`,
        'order',
        '/partner',
      );
    }

    void sendResendEmail({
      to: user.email,
      subject: `CampusSphere Order Confirmed: ${created.orderCode}`,
      html: `<div style="font-family:sans-serif;max-width:560px;margin:0 auto;color:#0f172a">
        <h2 style="color:#0D7A5F">Order ${escapeHtmlEmail(created.orderCode)} placed</h2>
        <p>Your order at <strong>${escapeHtmlEmail(rest.name)}</strong> has been received.</p>
        <p style="font-size:15px"><strong>Total:</strong> ₹${created.totalAmount}</p>
        <p style="color:#64748b;font-size:13px">Complete payment inside Orders to confirm kitchen preparation.</p>
      </div>`,
      text: `Order ${created.orderCode} placed at ${rest.name}. Total: INR ${created.totalAmount}.`,
    });

    io.to(`restaurant:${rest.id}`).emit('order:created', created);
    io.to(`user:${user.id}`).emit('order:updated', created);
    res.status(201).json({ order: created, items: resolvedLines });
  } catch (error) {
    console.error('Create order failed:', error);
    res.status(500).json({ error: 'Unable to place order right now' });
  }
});

app.patch('/api/orders/:id/status', requireAuth, async (req: AuthRequest, res) => {
  const id = Number(req.params['id']);
  const schema = z.object({
    status: z.enum([
      'pending',
      'accepted',
      'preparing',
      'ready_for_pickup',
      'picked_up',
      'out_for_delivery',
      'delivered',
      'cancelled',
    ]),
  });
  const parsed = schema.safeParse(req.body);
  if (!parsed.success || !Number.isInteger(id)) {
    res.status(400).json({ error: 'Invalid status update request' });
    return;
  }

  try {
    const user = req.dbUser!;
    const [ord] = await db.select().from(orders).where(eq(orders.id, id)).limit(1);
    if (!ord) {
      res.status(404).json({ error: 'Order not found' });
      return;
    }
    const [rest] = await db
      .select()
      .from(restaurants)
      .where(eq(restaurants.id, ord.restaurantId))
      .limit(1);
    const [del] = await db
      .select()
      .from(deliveryAssignments)
      .where(eq(deliveryAssignments.orderId, id))
      .limit(1);

    const canManage =
      user.role === 'super_admin' ||
      user.role === 'campus_admin' ||
      rest?.ownerUserId === user.id ||
      del?.deliveryPartnerId === user.id ||
      (ord.userId === user.id && parsed.data.status === 'cancelled' && ord.status === 'pending');

    if (!canManage) {
      res.status(403).json({ error: 'Forbidden: You cannot update this order status' });
      return;
    }

    const nextStatus = parsed.data.status;
    const [updated] = await db
      .update(orders)
      .set({
        status: nextStatus,
        deliveredAt: nextStatus === 'delivered' ? new Date() : ord.deliveredAt,
        updatedAt: new Date(),
      })
      .where(eq(orders.id, id))
      .returning();

    // Auto-open delivery assignment when ready_for_pickup
    if (nextStatus === 'ready_for_pickup' && ord.pickupPointId) {
      await db
        .insert(deliveryAssignments)
        .values({ orderId: id, status: 'assigned' })
        .onConflictDoNothing({ target: deliveryAssignments.orderId });
    }
    if (nextStatus === 'delivered' || nextStatus === 'cancelled') {
      await db
        .update(deliveryAssignments)
        .set({
          isSharingLocation: false,
          status: nextStatus === 'delivered' ? 'delivered' : 'rejected',
          deliveredAt: nextStatus === 'delivered' ? new Date() : null,
          updatedAt: new Date(),
        })
        .where(eq(deliveryAssignments.orderId, id));
    }

    await notifyUser(
      ord.userId,
      `Order ${ord.orderCode}: ${nextStatus.replace(/_/g, ' ')}`,
      `Your order from ${rest?.name ?? 'the restaurant'} is now ${nextStatus.replace(/_/g, ' ')}.`,
      'order',
      '/campuspods',
    );
    await logAudit(user.id, 'order.status_changed', 'order', id, {
      from: ord.status,
      to: nextStatus,
    });

    const [orderOwner] = await db
      .select({ email: users.email, fullName: users.fullName })
      .from(users)
      .where(eq(users.id, ord.userId))
      .limit(1);
    if (orderOwner?.email) {
      const readableStatus = nextStatus.replace(/_/g, ' ');
      void sendResendEmail({
        to: orderOwner.email,
        subject: `Order ${ord.orderCode} is now ${readableStatus}`,
        html: `<div style="font-family:sans-serif;max-width:560px;margin:0 auto;color:#0f172a">
          <h2 style="color:#0D7A5F">Order update: ${escapeHtmlEmail(ord.orderCode)}</h2>
          <p>Hi ${escapeHtmlEmail(orderOwner.fullName)}, your order from <strong>${escapeHtmlEmail(rest?.name ?? 'the restaurant')}</strong> is now <strong>${escapeHtmlEmail(readableStatus)}</strong>.</p>
        </div>`,
        text: `Hi ${orderOwner.fullName}, your CampusSphere order ${ord.orderCode} from ${rest?.name ?? 'the restaurant'} is now ${readableStatus}.`,
      });
    }

    io.to(`order:${id}`).emit('order:updated', updated);
    io.to(`user:${ord.userId}`).emit('order:updated', updated);
    io.to(`restaurant:${ord.restaurantId}`).emit('order:updated', updated);
    res.json({ order: updated });
  } catch (error) {
    console.error('Order status update error:', error);
    res.status(500).json({ error: 'Failed to update order status' });
  }
});

// Reviews
app.post('/api/reviews', requireAuth, async (req: AuthRequest, res) => {
  const schema = z.object({
    restaurantId: z.number().int().positive(),
    orderId: z.number().int().positive().optional().nullable(),
    rating: z.number().int().min(1).max(5),
    comment: z.string().min(3).max(500),
  });
  const parsed = schema.safeParse(req.body);
  if (!parsed.success) {
    res.status(400).json({ error: 'Invalid review submission' });
    return;
  }
  try {
    const [review] = await db
      .insert(reviews)
      .values({
        userId: req.dbUser!.id,
        restaurantId: parsed.data.restaurantId,
        orderId: parsed.data.orderId ?? null,
        rating: parsed.data.rating,
        comment: parsed.data.comment,
      })
      .returning();

    const stats = await db
      .select({
        avg: sql<string>`round(avg(${reviews.rating})::numeric, 2)::text`,
        count: sql<number>`count(*)::int`,
      })
      .from(reviews)
      .where(eq(reviews.restaurantId, parsed.data.restaurantId));

    if (stats[0]) {
      await db
        .update(restaurants)
        .set({ rating: stats[0].avg, ratingCount: stats[0].count })
        .where(eq(restaurants.id, parsed.data.restaurantId));
    }
    res.status(201).json({ review });
  } catch (error) {
    console.error('Review creation failed:', error);
    res.status(500).json({ error: 'Failed to submit review' });
  }
});

// Delivery Partner Endpoints & Real GPS Tracking
app.get(
  '/api/delivery/assignments',
  requireAuth,
  requireRoles('delivery_partner', 'super_admin', 'campus_admin'),
  async (req: AuthRequest, res) => {
    try {
      const user = req.dbUser!;
      const rows = await db
        .select()
        .from(deliveryAssignments)
        .where(
          user.role === 'super_admin' || user.role === 'campus_admin'
            ? undefined
            : or(
                isNull(deliveryAssignments.deliveryPartnerId),
                eq(deliveryAssignments.deliveryPartnerId, user.id),
              ),
        )
        .orderBy(desc(deliveryAssignments.updatedAt));

      const orderIds = rows.map((r) => r.orderId);
      const orderRows =
        orderIds.length > 0
          ? await db.select().from(orders).where(inArray(orders.id, orderIds))
          : [];
      const orderMap = new Map(orderRows.map((o) => [o.id, o]));
      const restRows = await db.select().from(restaurants);
      const restMap = new Map(restRows.map((r) => [r.id, r]));
      const pickupRows = await db.select().from(campusPickupPoints);
      const pickupMap = new Map(pickupRows.map((p) => [p.id, p]));

      const enriched = rows.map((a) => {
        const ord = orderMap.get(a.orderId);
        return {
          ...a,
          order: ord ?? null,
          restaurant: ord ? (restMap.get(ord.restaurantId) ?? null) : null,
          pickupPoint: ord?.pickupPointId ? (pickupMap.get(ord.pickupPointId) ?? null) : null,
        };
      });

      res.json({ assignments: enriched });
    } catch (error) {
      console.error('Delivery assignments error:', error);
      res.status(500).json({ error: 'Failed to load delivery assignments' });
    }
  },
);

app.post(
  '/api/delivery/:orderId/accept',
  requireAuth,
  requireRoles('delivery_partner', 'super_admin'),
  async (req: AuthRequest, res) => {
    const orderId = Number(req.params['orderId']);
    try {
      const user = req.dbUser!;
      const [existing] = await db
        .select()
        .from(deliveryAssignments)
        .where(eq(deliveryAssignments.orderId, orderId))
        .limit(1);
      if (!existing) {
        res.status(404).json({ error: 'Delivery assignment not found' });
        return;
      }
      if (existing.deliveryPartnerId && existing.deliveryPartnerId !== user.id && user.role !== 'super_admin') {
        res.status(409).json({ error: 'This delivery has already been claimed by another partner.' });
        return;
      }
      const [updated] = await db
        .update(deliveryAssignments)
        .set({
          deliveryPartnerId: user.id,
          status: 'accepted',
          acceptedAt: new Date(),
          updatedAt: new Date(),
        })
        .where(eq(deliveryAssignments.orderId, orderId))
        .returning();

      io.to(`order:${orderId}`).emit('delivery:assigned', updated);
      res.json({ assignment: updated });
    } catch (error) {
      console.error('Accept delivery error:', error);
      res.status(500).json({ error: 'Failed to accept delivery' });
    }
  },
);

app.get('/api/delivery/:orderId/location', requireAuth, async (req: AuthRequest, res) => {
  const orderId = Number(req.params['orderId']);
  try {
    const user = req.dbUser!;
    const [ord] = await db.select().from(orders).where(eq(orders.id, orderId)).limit(1);
    if (!ord) {
      res.status(404).json({ error: 'Order not found' });
      return;
    }
    const [assignment] = await db
      .select()
      .from(deliveryAssignments)
      .where(eq(deliveryAssignments.orderId, orderId))
      .limit(1);
    const [rest] = await db
      .select()
      .from(restaurants)
      .where(eq(restaurants.id, ord.restaurantId))
      .limit(1);
    const authorized =
      ord.userId === user.id ||
      rest?.ownerUserId === user.id ||
      assignment?.deliveryPartnerId === user.id ||
      user.role === 'campus_admin' ||
      user.role === 'super_admin';
    if (!authorized) {
      res.status(403).json({ error: 'Forbidden' });
      return;
    }

    const [loc] = await db
      .select()
      .from(deliveryLocations)
      .where(eq(deliveryLocations.orderId, orderId))
      .orderBy(desc(deliveryLocations.recordedAt))
      .limit(1);

    if (!loc) {
      res.json({ location: null, status: 'unavailable' });
      return;
    }
    let distanceKm: number | null = null;
    let etaMinutes: number | null = null;
    if (ord.pickupPointId) {
      const [pickup] = await db
        .select()
        .from(campusPickupPoints)
        .where(eq(campusPickupPoints.id, ord.pickupPointId))
        .limit(1);
      if (pickup) {
        distanceKm = Number(
          haversineDistanceKm(loc.latitude, loc.longitude, pickup.latitude, pickup.longitude).toFixed(2),
        );
        etaMinutes = estimateEtaMinutes(distanceKm);
      }
    }
    res.json({
      location: { ...loc, distanceKm, etaMinutes },
      isSharingLocation: assignment?.isSharingLocation ?? false,
      status: 'available',
    });
  } catch (error) {
    console.error('Get location error:', error);
    res.status(500).json({ error: 'Failed to retrieve location' });
  }
});

app.post(
  '/api/delivery/:orderId/location',
  requireAuth,
  requireRoles('delivery_partner', 'super_admin'),
  async (req: AuthRequest, res) => {
    const orderId = Number(req.params['orderId']);
    const schema = z.object({
      latitude: z.number().min(-90).max(90),
      longitude: z.number().min(-180).max(180),
      accuracyMeters: z.number().min(0).max(5000).optional(),
      heading: z.number().min(0).max(360).optional(),
    });
    const parsed = schema.safeParse(req.body);
    if (!parsed.success || !Number.isInteger(orderId)) {
      res.status(400).json({ error: 'Invalid GPS coordinates' });
      return;
    }
    try {
      const broadcast = await persistAndBroadcastGps(req.dbUser!, {
        orderId,
        ...parsed.data,
      });
      res.status(201).json({ location: broadcast });
    } catch (error) {
      res.status(403).json({ error: (error as Error).message });
    }
  },
);

app.post(
  '/api/delivery/:orderId/stop-sharing',
  requireAuth,
  requireRoles('delivery_partner', 'super_admin'),
  async (req: AuthRequest, res) => {
    const orderId = Number(req.params['orderId']);
    try {
      await db
        .update(deliveryAssignments)
        .set({ isSharingLocation: false, updatedAt: new Date() })
        .where(eq(deliveryAssignments.orderId, orderId));
      io.to(`order:${orderId}`).emit('delivery:sharing_stopped', { orderId });
      res.json({ ok: true });
    } catch (error) {
      console.error('Stop sharing error:', error);
      res.status(500).json({ error: 'Failed to stop location sharing' });
    }
  },
);

// CampusFeast Events
app.get('/api/events', optionalAuth, async (req: AuthRequest, res) => {
  try {
    const campusFilter = req.query['campusId'] ? Number(req.query['campusId']) : undefined;
    const rows = campusFilter
      ? await db
          .select()
          .from(events)
          .where(eq(events.campusId, campusFilter))
          .orderBy(desc(events.createdAt))
      : await db.select().from(events).orderBy(desc(events.createdAt));

    const eventIds = rows.map((e) => e.id);
    const quoteRows =
      eventIds.length > 0
        ? await db
            .select()
            .from(eventFoodRequests)
            .where(inArray(eventFoodRequests.eventId, eventIds))
        : [];
    const restRows = await db.select().from(restaurants);
    const restMap = new Map(restRows.map((r) => [r.id, r.name]));

    res.json({
      events: rows.map((ev) => ({
        ...ev,
        quotations: quoteRows
          .filter((q) => q.eventId === ev.id)
          .map((q) => ({ ...q, restaurantName: restMap.get(q.restaurantId) ?? 'Partner' })),
      })),
    });
  } catch (error) {
    console.error('Events fetch error:', error);
    res.status(500).json({ error: 'Failed to load events' });
  }
});

app.post('/api/events', requireAuth, async (req: AuthRequest, res) => {
  const schema = z.object({
    campusId: z.number().int().positive(),
    name: z.string().min(3).max(160),
    description: z.string().min(6).max(600),
    venue: z.string().min(2).max(160),
    eventDate: z.string(),
    expectedAttendance: z.number().int().min(10).max(10000),
    vegRatioPercent: z.number().int().min(0).max(100),
    budgetPerStudent: z.number().int().min(40).max(2000),
    foodCategories: z.array(z.string()).min(1),
    restaurantIds: z.array(z.number().int().positive()).optional(),
  });
  const parsed = schema.safeParse(req.body);
  if (!parsed.success) {
    res.status(400).json({ error: 'Invalid event payload', details: parsed.error.flatten() });
    return;
  }

  try {
    const estimate = estimateCampusFeastDemand({
      expectedAttendance: parsed.data.expectedAttendance,
      vegRatioPercent: parsed.data.vegRatioPercent,
      budgetPerStudent: parsed.data.budgetPerStudent,
      categories: parsed.data.foodCategories,
    });

    const [created] = await db
      .insert(events)
      .values({
        campusId: parsed.data.campusId,
        organizerUserId: req.dbUser!.id,
        name: parsed.data.name,
        description: parsed.data.description,
        venue: parsed.data.venue,
        eventDate: new Date(parsed.data.eventDate),
        expectedAttendance: parsed.data.expectedAttendance,
        vegRatioPercent: parsed.data.vegRatioPercent,
        budgetPerStudent: parsed.data.budgetPerStudent,
        foodCategories: parsed.data.foodCategories,
        estimatedQuantityBreakdown: estimate.estimatedQuantityBreakdown,
        estimatedTotalCost: estimate.estimatedTotalCost,
        calculationSummary: estimate.calculationSummary,
        status: 'submitted',
      })
      .returning();

    if (parsed.data.restaurantIds && parsed.data.restaurantIds.length > 0) {
      await db.insert(eventFoodRequests).values(
        parsed.data.restaurantIds.map((restaurantId) => ({
          eventId: created.id,
          restaurantId,
          status: 'pending' as const,
        })),
      );
    }

    res.status(201).json({ event: created, estimate });
  } catch (error) {
    console.error('Create event failed:', error);
    res.status(500).json({ error: 'Failed to create campus event request' });
  }
});

app.post(
  '/api/events/:id/quote',
  requireAuth,
  requireRoles('restaurant_partner', 'super_admin'),
  async (req: AuthRequest, res) => {
    const eventId = Number(req.params['id']);
    const schema = z.object({
      restaurantId: z.number().int().positive(),
      quotedTotalCost: z.number().int().min(100),
      quotationNotes: z.string().max(400),
    });
    const parsed = schema.safeParse(req.body);
    if (!parsed.success) {
      res.status(400).json({ error: 'Invalid quotation details' });
      return;
    }
    try {
      const [rest] = await db
        .select()
        .from(restaurants)
        .where(eq(restaurants.id, parsed.data.restaurantId))
        .limit(1);
      if (req.dbUser!.role === 'restaurant_partner' && rest?.ownerUserId !== req.dbUser!.id) {
        res.status(403).json({ error: 'Forbidden' });
        return;
      }
      const [quote] = await db
        .insert(eventFoodRequests)
        .values({
          eventId,
          restaurantId: parsed.data.restaurantId,
          quotedTotalCost: parsed.data.quotedTotalCost,
          quotationNotes: parsed.data.quotationNotes,
          status: 'pending',
        })
        .onConflictDoUpdate({
          target: [eventFoodRequests.eventId, eventFoodRequests.restaurantId],
          set: {
            quotedTotalCost: parsed.data.quotedTotalCost,
            quotationNotes: parsed.data.quotationNotes,
            updatedAt: new Date(),
          },
        })
        .returning();
      await db
        .update(events)
        .set({ status: 'quoted', updatedAt: new Date() })
        .where(eq(events.id, eventId));
      res.json({ quotation: quote });
    } catch (error) {
      console.error('Event quote error:', error);
      res.status(500).json({ error: 'Failed to submit quotation' });
    }
  },
);

app.patch(
  '/api/events/:id/decision',
  requireAuth,
  requireRoles('campus_admin', 'super_admin'),
  async (req: AuthRequest, res) => {
    const id = Number(req.params['id']);
    const schema = z.object({
      status: z.enum(['approved', 'rejected', 'completed']),
      adminNotes: z.string().max(400).optional(),
    });
    const parsed = schema.safeParse(req.body);
    if (!parsed.success) {
      res.status(400).json({ error: 'Invalid decision' });
      return;
    }
    try {
      const [updated] = await db
        .update(events)
        .set({
          status: parsed.data.status,
          adminNotes: parsed.data.adminNotes ?? null,
          updatedAt: new Date(),
        })
        .where(eq(events.id, id))
        .returning();
      if (!updated) {
        res.status(404).json({ error: 'Event not found' });
        return;
      }
      await notifyUser(
        updated.organizerUserId,
        `CampusFeast event ${parsed.data.status}`,
        `"${updated.name}" was marked ${parsed.data.status} by campus administration.`,
        'event',
        '/campusfeast',
      );
      await logAudit(req.dbUser!.id, 'event.decision', 'event', id, {
        status: parsed.data.status,
      });
      res.json({ event: updated });
    } catch (error) {
      console.error('Event decision error:', error);
      res.status(500).json({ error: 'Failed to update event status' });
    }
  },
);

// Notifications
app.get('/api/notifications', requireAuth, async (req: AuthRequest, res) => {
  try {
    const rows = await db
      .select()
      .from(notifications)
      .where(eq(notifications.userId, req.dbUser!.id))
      .orderBy(desc(notifications.createdAt))
      .limit(50);
    res.json({ notifications: rows });
  } catch (error) {
    console.error('Notifications fetch error:', error);
    res.status(500).json({ error: 'Failed to load notifications' });
  }
});

app.post('/api/notifications/read-all', requireAuth, async (req: AuthRequest, res) => {
  try {
    await db
      .update(notifications)
      .set({ isRead: true })
      .where(eq(notifications.userId, req.dbUser!.id));
    res.json({ ok: true });
  } catch (error) {
    res.status(500).json({ error: 'Failed to mark notifications read' });
  }
});

// Restaurant Partner Dashboard APIs
app.get(
  '/api/restaurant/mine',
  requireAuth,
  requireRoles('restaurant_partner', 'super_admin'),
  async (req: AuthRequest, res) => {
    try {
      const user = req.dbUser!;
      const restRows =
        user.role === 'super_admin'
          ? await db.select().from(restaurants).orderBy(restaurants.id)
          : await db
              .select()
              .from(restaurants)
              .where(eq(restaurants.ownerUserId, user.id))
              .orderBy(restaurants.id);
      const restIds = restRows.map((r) => r.id);
      const items =
        restIds.length > 0
          ? await db.select().from(foodItems).where(inArray(foodItems.restaurantId, restIds))
          : [];
      const deals =
        restIds.length > 0
          ? await db.select().from(groupDeals).where(inArray(groupDeals.restaurantId, restIds))
          : [];
      res.json({ restaurants: restRows, items, groupDeals: deals });
    } catch (error) {
      console.error('restaurant/mine error:', error);
      res.status(500).json({ error: 'Failed to load partner dashboard' });
    }
  },
);

app.post(
  '/api/restaurant/register',
  requireAuth,
  requireRoles('restaurant_partner', 'super_admin'),
  async (req: AuthRequest, res) => {
    const schema = z.object({
      campusId: z.number().int().positive(),
      name: z.string().min(2).max(120),
      description: z.string().min(10).max(400),
      cuisineType: z.string().min(2).max(80),
      locationText: z.string().min(3).max(160),
      latitude: z.number().min(-90).max(90),
      longitude: z.number().min(-180).max(180),
      avgPrepMins: z.number().int().min(5).max(90).default(18),
      minOrderAmount: z.number().int().min(0).max(500).default(50),
      imageUrl: z
        .string()
        .url()
        .max(500)
        .refine((val) => val.startsWith('https://'), 'Image URL must use HTTPS')
        .optional()
        .nullable(),
    });
    const parsed = schema.safeParse(req.body);
    if (!parsed.success) {
      res.status(400).json({ error: 'Invalid restaurant details', details: parsed.error.flatten() });
      return;
    }
    try {
      const slug = `${parsed.data.name
        .toLowerCase()
        .replace(/[^a-z0-9]+/g, '-')
        .replace(/(^-|-$)/g, '')}-${crypto.randomBytes(2).toString('hex')}`;
      const [created] = await db
        .insert(restaurants)
        .values({
          ...parsed.data,
          imageUrl: parsed.data.imageUrl ?? null,
          ownerUserId: req.dbUser!.id,
          slug,
          approvalStatus: req.dbUser!.role === 'super_admin' ? 'approved' : 'pending',
          isOpen: true,
        })
        .returning();
      await db.insert(restaurantMenus).values({
        restaurantId: created.id,
        name: 'Primary Campus Menu',
      });
      res.status(201).json({ restaurant: created });
    } catch (error) {
      console.error('Register restaurant failed:', error);
      res.status(500).json({ error: 'Failed to register restaurant' });
    }
  },
);

app.post(
  '/api/restaurant/:id/items',
  requireAuth,
  requireRoles('restaurant_partner', 'super_admin'),
  async (req: AuthRequest, res) => {
    const restaurantId = Number(req.params['id']);
    const schema = z.object({
      categoryId: z.number().int().positive(),
      name: z.string().min(2).max(120),
      description: z.string().min(4).max(300),
      price: z.number().int().min(5).max(5000),
      discountedPrice: z.number().int().min(5).max(5000).optional().nullable(),
      offerLabel: z.string().max(40).optional().nullable(),
      dietaryType: z.enum(['veg', 'non_veg', 'vegan', 'jain']),
      prepTimeMins: z.number().int().min(2).max(90).default(15),
      imageUrl: z
        .string()
        .url()
        .max(500)
        .refine((val) => val.startsWith('https://'), 'Image URL must use HTTPS')
        .optional()
        .nullable(),
    });
    const parsed = schema.safeParse(req.body);
    if (!parsed.success) {
      res.status(400).json({ error: 'Invalid menu item payload' });
      return;
    }
    try {
      const [rest] = await db
        .select()
        .from(restaurants)
        .where(eq(restaurants.id, restaurantId))
        .limit(1);
      if (!rest) {
        res.status(404).json({ error: 'Restaurant not found' });
        return;
      }
      if (req.dbUser!.role === 'restaurant_partner' && rest.ownerUserId !== req.dbUser!.id) {
        res.status(403).json({ error: 'Forbidden' });
        return;
      }
      const [item] = await db
        .insert(foodItems)
        .values({
          restaurantId,
          ...parsed.data,
          imageUrl: parsed.data.imageUrl ?? null,
          discountedPrice: parsed.data.discountedPrice ?? null,
          offerLabel: parsed.data.offerLabel ?? null,
        })
        .returning();
      res.status(201).json({ item });
    } catch (error) {
      console.error('Create food item error:', error);
      res.status(500).json({ error: 'Failed to create menu item' });
    }
  },
);

app.patch(
  '/api/restaurant/items/:itemId',
  requireAuth,
  requireRoles('restaurant_partner', 'super_admin'),
  async (req: AuthRequest, res) => {
    const itemId = Number(req.params['itemId']);
    const schema = z.object({
      price: z.number().int().min(5).max(5000).optional(),
      discountedPrice: z.number().int().min(5).max(5000).optional().nullable(),
      isAvailable: z.boolean().optional(),
      offerLabel: z.string().max(40).optional().nullable(),
    });
    const parsed = schema.safeParse(req.body);
    if (!parsed.success) {
      res.status(400).json({ error: 'Invalid update payload' });
      return;
    }
    try {
      const [existing] = await db
        .select()
        .from(foodItems)
        .where(eq(foodItems.id, itemId))
        .limit(1);
      if (!existing) {
        res.status(404).json({ error: 'Menu item not found' });
        return;
      }
      const [rest] = await db
        .select()
        .from(restaurants)
        .where(eq(restaurants.id, existing.restaurantId))
        .limit(1);
      if (req.dbUser!.role === 'restaurant_partner' && rest?.ownerUserId !== req.dbUser!.id) {
        res.status(403).json({ error: 'Forbidden' });
        return;
      }
      const [updated] = await db
        .update(foodItems)
        .set({ ...parsed.data, updatedAt: new Date() })
        .where(eq(foodItems.id, itemId))
        .returning();
      res.json({ item: updated });
    } catch (error) {
      res.status(500).json({ error: 'Failed to update menu item' });
    }
  },
);

app.get(
  '/api/restaurant/:id/analytics',
  requireAuth,
  requireRoles('restaurant_partner', 'super_admin'),
  async (req: AuthRequest, res) => {
    const restaurantId = Number(req.params['id']);
    try {
      const [rest] = await db
        .select()
        .from(restaurants)
        .where(eq(restaurants.id, restaurantId))
        .limit(1);
      if (!rest) {
        res.status(404).json({ error: 'Restaurant not found' });
        return;
      }
      if (req.dbUser!.role === 'restaurant_partner' && rest.ownerUserId !== req.dbUser!.id) {
        res.status(403).json({ error: 'Forbidden' });
        return;
      }
      const [totals] = await db
        .select({
          orderCount: sql<number>`count(*)::int`,
          grossRevenue: sql<number>`coalesce(sum(${orders.totalAmount}), 0)::int`,
          paidRevenue: sql<number>`coalesce(sum(case when ${orders.paymentStatus} = 'paid' then ${orders.totalAmount} else 0 end), 0)::int`,
        })
        .from(orders)
        .where(eq(orders.restaurantId, restaurantId));
      res.json({ analytics: totals ?? { orderCount: 0, grossRevenue: 0, paidRevenue: 0 } });
    } catch (error) {
      res.status(500).json({ error: 'Failed to compute analytics' });
    }
  },
);

// Campus Admin / Super Admin APIs
app.get(
  '/api/admin/overview',
  requireAuth,
  requireRoles('campus_admin', 'super_admin'),
  async (_req: AuthRequest, res) => {
    try {
      const [campusRows, pickupRows, restRows, userRows, eventRows, orderStats, logs] =
        await Promise.all([
          db.select().from(campuses).orderBy(campuses.id),
          db.select().from(campusPickupPoints).orderBy(campusPickupPoints.id),
          db.select().from(restaurants).orderBy(desc(restaurants.createdAt)),
          db
            .select({
              id: users.id,
              email: users.email,
              fullName: users.fullName,
              role: users.role,
              campusId: users.campusId,
              createdAt: users.createdAt,
            })
            .from(users)
            .orderBy(desc(users.createdAt))
            .limit(100),
          db.select().from(events).orderBy(desc(events.createdAt)),
          db
            .select({
              totalOrders: sql<number>`count(*)::int`,
              totalRevenue: sql<number>`coalesce(sum(${orders.totalAmount}), 0)::int`,
            })
            .from(orders),
          db.select().from(auditLogs).orderBy(desc(auditLogs.createdAt)).limit(40),
        ]);
      res.json({
        campuses: campusRows,
        pickupPoints: pickupRows,
        restaurants: restRows,
        users: userRows,
        events: eventRows,
        orderStats: orderStats[0] ?? { totalOrders: 0, totalRevenue: 0 },
        auditLogs: logs,
      });
    } catch (error) {
      console.error('Admin overview failed:', error);
      res.status(500).json({ error: 'Failed to load admin console' });
    }
  },
);

app.patch(
  '/api/admin/campus/:id',
  requireAuth,
  requireRoles('campus_admin', 'super_admin'),
  async (req: AuthRequest, res) => {
    const id = Number(req.params['id']);
    const schema = z.object({
      announcement: z.string().max(400).optional().nullable(),
      requiresStudentApproval: z.boolean().optional(),
    });
    const parsed = schema.safeParse(req.body);
    if (!parsed.success) {
      res.status(400).json({ error: 'Invalid campus update' });
      return;
    }
    try {
      const [updated] = await db
        .update(campuses)
        .set(parsed.data)
        .where(eq(campuses.id, id))
        .returning();
      res.json({ campus: updated });
    } catch (error) {
      res.status(500).json({ error: 'Failed to update campus settings' });
    }
  },
);

app.post(
  '/api/admin/pickup-points',
  requireAuth,
  requireRoles('campus_admin', 'super_admin'),
  async (req: AuthRequest, res) => {
    const schema = z.object({
      campusId: z.number().int().positive(),
      name: z.string().min(3).max(120),
      zone: z.string().min(2).max(80),
      instructions: z.string().min(5).max(300),
      latitude: z.number().min(-90).max(90),
      longitude: z.number().min(-180).max(180),
    });
    const parsed = schema.safeParse(req.body);
    if (!parsed.success) {
      res.status(400).json({ error: 'Invalid pickup point details' });
      return;
    }
    try {
      const [created] = await db
        .insert(campusPickupPoints)
        .values({ ...parsed.data, isVerified: true, isActive: true })
        .returning();
      await logAudit(req.dbUser!.id, 'pickup.created', 'campus_pickup_point', created.id);
      res.status(201).json({ pickupPoint: created });
    } catch (error) {
      res.status(500).json({ error: 'Failed to add pickup point' });
    }
  },
);

app.patch(
  '/api/admin/restaurants/:id/approval',
  requireAuth,
  requireRoles('campus_admin', 'super_admin'),
  async (req: AuthRequest, res) => {
    const id = Number(req.params['id']);
    const schema = z.object({ approvalStatus: z.enum(['approved', 'rejected', 'pending']) });
    const parsed = schema.safeParse(req.body);
    if (!parsed.success) {
      res.status(400).json({ error: 'Invalid approval status' });
      return;
    }
    try {
      const [updated] = await db
        .update(restaurants)
        .set({ approvalStatus: parsed.data.approvalStatus })
        .where(eq(restaurants.id, id))
        .returning();
      await logAudit(req.dbUser!.id, 'restaurant.approval', 'restaurant', id, parsed.data);
      res.json({ restaurant: updated });
    } catch (error) {
      res.status(500).json({ error: 'Failed to update restaurant approval' });
    }
  },
);

app.patch(
  '/api/admin/users/:id/role',
  requireAuth,
  requireRoles('super_admin'),
  async (req: AuthRequest, res) => {
    const id = Number(req.params['id']);
    const schema = z.object({
      role: z.enum([
        'student',
        'restaurant_partner',
        'campus_admin',
        'delivery_partner',
        'super_admin',
      ]),
    });
    const parsed = schema.safeParse(req.body);
    if (!parsed.success) {
      res.status(400).json({ error: 'Invalid role' });
      return;
    }
    try {
      const [updated] = await db
        .update(users)
        .set({ role: parsed.data.role, updatedAt: new Date() })
        .where(eq(users.id, id))
        .returning({
          id: users.id,
          email: users.email,
          fullName: users.fullName,
          role: users.role,
        });
      await logAudit(req.dbUser!.id, 'user.role_updated', 'user', id, parsed.data);
      res.json({ user: updated });
    } catch (error) {
      res.status(500).json({ error: 'Failed to update user role' });
    }
  },
);

// Razorpay Test Mode Payment Integration
app.post('/api/payments/razorpay/order', requireAuth, async (req: AuthRequest, res) => {
  const cfg = getRazorpayConfig();
  if (!cfg.configured || !cfg.keyId || !cfg.keySecret) {
    res.status(503).json({
      error: 'Razorpay credentials are not configured on the server.',
      missingVars: cfg.missingVars,
    });
    return;
  }

  const schema = z.object({ orderId: z.number().int().positive() });
  const parsed = schema.safeParse(req.body);
  if (!parsed.success) {
    res.status(400).json({ error: 'Invalid order ID' });
    return;
  }

  try {
    const [ord] = await db
      .select()
      .from(orders)
      .where(and(eq(orders.id, parsed.data.orderId), eq(orders.userId, req.dbUser!.id)))
      .limit(1);
    if (!ord) {
      res.status(404).json({ error: 'Order not found' });
      return;
    }
    if (ord.paymentStatus === 'paid') {
      res.status(409).json({ error: 'Order is already paid' });
      return;
    }

    const authToken = Buffer.from(`${cfg.keyId}:${cfg.keySecret}`).toString('base64');
    const response = await fetch('https://api.razorpay.com/v1/orders', {
      method: 'POST',
      headers: {
        Authorization: `Basic ${authToken}`,
        'Content-Type': 'application/json',
      },
      body: JSON.stringify({
        amount: ord.totalAmount * 100,
        currency: 'INR',
        receipt: ord.orderCode,
      }),
    });

    if (!response.ok) {
      const errText = await response.text();
      console.error('Razorpay order API failed:', errText);
      res.status(502).json({ error: 'Unable to initiate Razorpay payment order' });
      return;
    }

    const rzpOrder = (await response.json()) as { id: string; amount: number; currency: string };
    await db
      .update(payments)
      .set({
        providerOrderId: rzpOrder.id,
        status: 'pending_gateway',
        updatedAt: new Date(),
      })
      .where(eq(payments.orderId, ord.id));

    await db
      .update(orders)
      .set({ paymentStatus: 'pending_gateway', updatedAt: new Date() })
      .where(eq(orders.id, ord.id));

    res.json({
      razorpayOrderId: rzpOrder.id,
      amount: rzpOrder.amount,
      currency: rzpOrder.currency,
      keyId: cfg.keyId,
      mode: cfg.mode,
    });
  } catch (error) {
    console.error('Razorpay order error:', error);
    res.status(500).json({ error: 'Payment initialization failed' });
  }
});

app.post('/api/payments/razorpay/verify', requireAuth, async (req: AuthRequest, res) => {
  const cfg = getRazorpayConfig();
  if (!cfg.configured || !cfg.keySecret) {
    res.status(503).json({ error: 'Razorpay credentials not configured on server.' });
    return;
  }

  const schema = z.object({
    orderId: z.number().int().positive(),
    razorpayOrderId: z.string().min(4),
    razorpayPaymentId: z.string().min(4),
    razorpaySignature: z.string().min(8),
  });
  const parsed = schema.safeParse(req.body);
  if (!parsed.success) {
    res.status(400).json({ error: 'Invalid payment verification payload' });
    return;
  }

  const valid = verifyRazorpaySignature({
    razorpayOrderId: parsed.data.razorpayOrderId,
    razorpayPaymentId: parsed.data.razorpayPaymentId,
    signature: parsed.data.razorpaySignature,
    secret: cfg.keySecret,
  });

  if (!valid) {
    await logAudit(req.dbUser!.id, 'payment.signature_invalid', 'order', parsed.data.orderId);
    res.status(400).json({ error: 'Invalid payment signature. Order was not marked paid.' });
    return;
  }

  try {
    const [existingPayment] = await db
      .select()
      .from(payments)
      .where(eq(payments.orderId, parsed.data.orderId))
      .limit(1);
    if (!existingPayment || existingPayment.userId !== req.dbUser!.id) {
      res.status(404).json({ error: 'Payment record not found' });
      return;
    }
    if (existingPayment.status === 'paid') {
      res.json({ verified: true, duplicate: true });
      return;
    }
    if (
      !existingPayment.providerOrderId ||
      existingPayment.providerOrderId !== parsed.data.razorpayOrderId
    ) {
      await logAudit(req.dbUser!.id, 'payment.order_mismatch', 'order', parsed.data.orderId);
      res.status(400).json({ error: 'Razorpay order ID does not match this order record.' });
      return;
    }

    await db
      .update(payments)
      .set({
        providerPaymentId: parsed.data.razorpayPaymentId,
        signatureVerified: true,
        status: 'paid',
        updatedAt: new Date(),
      })
      .where(eq(payments.id, existingPayment.id));

    await db
      .update(orders)
      .set({ paymentStatus: 'paid', updatedAt: new Date() })
      .where(eq(orders.id, parsed.data.orderId));

    await logAudit(req.dbUser!.id, 'payment.verified', 'order', parsed.data.orderId, {
      providerPaymentId: parsed.data.razorpayPaymentId,
    });

    void sendResendEmail({
      to: req.dbUser!.email,
      subject: 'CampusSphere Payment Receipt',
      html: `<div style="font-family:sans-serif;max-width:560px;margin:0 auto;color:#0f172a">
        <h2 style="color:#0D7A5F">Payment Verified</h2>
        <p>Your Razorpay payment (<code>${escapeHtmlEmail(parsed.data.razorpayPaymentId)}</code>) has been verified for ₹${Math.round(existingPayment.amountPaise / 100)}.</p>
      </div>`,
      text: `Your Razorpay payment ${parsed.data.razorpayPaymentId} has been verified for INR ${Math.round(existingPayment.amountPaise / 100)}.`,
    });

    io.to(`user:${req.dbUser!.id}`).emit('order:updated', { orderId: parsed.data.orderId });
    res.json({ verified: true });
  } catch (error) {
    console.error('Payment verify error:', error);
    res.status(500).json({ error: 'Failed to finalize verified payment' });
  }
});

app.post('/api/payments/razorpay/webhook', async (req: Request & { rawBody?: string }, res) => {
  const cfg = getRazorpayConfig();
  if (!cfg.webhookSecret) {
    res.status(503).json({ error: 'Webhook secret not configured' });
    return;
  }
  const signature = String(req.headers['x-razorpay-signature'] || '');
  const rawBody = req.rawBody || JSON.stringify(req.body);
  const valid = verifyRazorpayWebhookSignature({
    rawBody,
    signature,
    webhookSecret: cfg.webhookSecret,
  });
  if (!valid) {
    res.status(400).json({ error: 'Invalid webhook signature' });
    return;
  }
  try {
    const event = req.body as {
      event?: string;
      payload?: { payment?: { entity?: { order_id?: string; id?: string } } };
    };
    const rzpOrderId = event.payload?.payment?.entity?.order_id;
    const rzpPaymentId = event.payload?.payment?.entity?.id;
    if (event.event === 'payment.captured' && rzpOrderId && rzpPaymentId) {
      const [pay] = await db
        .select()
        .from(payments)
        .where(eq(payments.providerOrderId, rzpOrderId))
        .limit(1);
      if (pay && pay.status !== 'paid') {
        await db
          .update(payments)
          .set({
            providerPaymentId: rzpPaymentId,
            signatureVerified: true,
            status: 'paid',
            updatedAt: new Date(),
          })
          .where(eq(payments.id, pay.id));
        await db
          .update(orders)
          .set({ paymentStatus: 'paid', updatedAt: new Date() })
          .where(eq(orders.id, pay.orderId));
      }
    }
    res.json({ received: true });
  } catch (error) {
    console.error('Webhook handling failed:', error);
    res.status(500).json({ error: 'Webhook processing error' });
  }
});

// Resend Password Reset Email Endpoint
app.post('/api/auth/send-password-reset', authEmailLimiter, async (req, res) => {
  const resendCfg = getResendConfig();
  if (!resendCfg.configured) {
    res.status(503).json({
      error: 'Resend email delivery is not configured on the server.',
      missingVars: resendCfg.missingVars,
    });
    return;
  }

  const schema = z.object({ email: z.string().email().max(200) });
  const parsed = schema.safeParse(req.body);
  if (!parsed.success) {
    res.status(400).json({ error: 'Please enter a valid email address.' });
    return;
  }

  try {
    const resetLink = await adminAuth.generatePasswordResetLink(parsed.data.email.trim());
    await sendResendEmail({
      to: parsed.data.email.trim(),
      subject: 'Reset your CampusSphere password',
      html: `<div style="font-family:sans-serif;max-width:560px;margin:0 auto;color:#0f172a">
        <h2 style="color:#0D7A5F">Password Reset Request</h2>
        <p>Click the link below to set a new password for your CampusSphere account:</p>
        <p><a href="${escapeHtmlEmail(resetLink)}" style="display:inline-block;background:#0D7A5F;color:#ffffff;padding:10px 18px;border-radius:6px;text-decoration:none;font-weight:600">Reset Password</a></p>
        <p style="color:#64748b;font-size:13px;margin-top:24px">If you did not request this, you can safely ignore this email.</p>
      </div>`,
      text: `Reset your CampusSphere password using this link: ${resetLink}`,
    });
  } catch (err) {
    // Intentionally suppress user-not-found errors to prevent account enumeration
    console.warn('Password reset email skipped:', (err as Error).message);
  }

  res.json({
    sent: true,
    message: 'If an account exists for that email, a password reset link has been sent.',
  });
});

// Cloudinary Signed Upload Parameters (server-side signature only; never exposes API secret)
app.post(
  '/api/uploads/cloudinary/signature',
  requireAuth,
  requireRoles('restaurant_partner', 'campus_admin', 'super_admin'),
  (req: AuthRequest, res) => {
    const cfg = getCloudinaryConfig();
    if (!cfg.configured || !cfg.cloudName || !cfg.apiKey || !cfg.apiSecret) {
      res.status(503).json({
        error: 'Cloudinary image uploads are not configured on the server.',
        missingVars: cfg.missingVars,
      });
      return;
    }

    const schema = z.object({
      folder: z
        .enum(['campussphere/restaurants', 'campussphere/dishes'])
        .default('campussphere/dishes'),
    });
    const parsed = schema.safeParse(req.body ?? {});
    if (!parsed.success) {
      res.status(400).json({ error: 'Invalid upload folder specified.' });
      return;
    }

    const timestamp = Math.floor(Date.now() / 1000);
    const paramsToSign = {
      folder: parsed.data.folder,
      timestamp,
    };
    const signature = signCloudinaryUploadParams(paramsToSign, cfg.apiSecret);

    res.json({
      cloudName: cfg.cloudName,
      apiKey: cfg.apiKey,
      timestamp,
      folder: parsed.data.folder,
      signature,
    });
  },
);

// Admin-only secret-free configuration health report
app.get(
  '/api/config/health',
  requireAuth,
  requireRoles('campus_admin', 'super_admin'),
  (_req, res) => {
    res.json({
      ...getIntegrationStatusReport(),
      checkedAt: new Date().toISOString(),
    });
  },
);

// Admin-only live connectivity probe for configured integrations (no secrets echoed)
app.post(
  '/api/config/health/test',
  requireAuth,
  requireRoles('campus_admin', 'super_admin'),
  async (_req, res) => {
    type ProbeResult = {
      status: 'ok' | 'error' | 'unconfigured';
      message: string;
      httpStatus?: number;
    };
    const results: Record<string, ProbeResult> = {};

    // Database check
    try {
      await db.execute(sql`SELECT 1`);
      results['database'] = { status: 'ok', message: 'PostgreSQL connection verified.' };
    } catch {
      results['database'] = { status: 'error', message: 'PostgreSQL query failed.' };
    }

    // Razorpay check
    const rzp = getRazorpayConfig();
    if (!rzp.configured || !rzp.keyId || !rzp.keySecret) {
      results['razorpay'] = {
        status: 'unconfigured',
        message: `Missing: ${rzp.missingVars.join(', ')}`,
      };
    } else {
      try {
        const authToken = Buffer.from(`${rzp.keyId}:${rzp.keySecret}`).toString('base64');
        const r = await fetch('https://api.razorpay.com/v1/orders?count=1', {
          headers: { Authorization: `Basic ${authToken}` },
        });
        results['razorpay'] = r.ok
          ? { status: 'ok', httpStatus: r.status, message: `Razorpay API reachable (${rzp.mode} mode).` }
          : { status: 'error', httpStatus: r.status, message: `Razorpay rejected credentials (HTTP ${r.status}).` };
      } catch {
        results['razorpay'] = { status: 'error', message: 'Network error reaching Razorpay API.' };
      }
    }

    // Resend check
    const resend = getResendConfig();
    if (!resend.configured || !resend.apiKey) {
      results['resend'] = {
        status: 'unconfigured',
        message: `Missing: ${resend.missingVars.join(', ')}`,
      };
    } else {
      try {
        const r = await fetch('https://api.resend.com/domains', {
          headers: { Authorization: `Bearer ${resend.apiKey}` },
        });
        results['resend'] = r.ok
          ? { status: 'ok', httpStatus: r.status, message: 'Resend API key verified.' }
          : { status: 'error', httpStatus: r.status, message: `Resend rejected API key (HTTP ${r.status}).` };
      } catch {
        results['resend'] = { status: 'error', message: 'Network error reaching Resend API.' };
      }
    }

    // Cloudinary check
    const cloud = getCloudinaryConfig();
    if (!cloud.configured || !cloud.cloudName || !cloud.apiKey || !cloud.apiSecret) {
      results['cloudinary'] = {
        status: 'unconfigured',
        message: `Missing: ${cloud.missingVars.join(', ')}`,
      };
    } else {
      try {
        const authToken = Buffer.from(`${cloud.apiKey}:${cloud.apiSecret}`).toString('base64');
        const r = await fetch(
          `https://api.cloudinary.com/v1_1/${encodeURIComponent(cloud.cloudName)}/resources/image?max_results=1`,
          { headers: { Authorization: `Basic ${authToken}` } },
        );
        results['cloudinary'] = r.ok
          ? { status: 'ok', httpStatus: r.status, message: 'Cloudinary Admin API reachable.' }
          : { status: 'error', httpStatus: r.status, message: `Cloudinary rejected credentials (HTTP ${r.status}).` };
      } catch {
        results['cloudinary'] = { status: 'error', message: 'Network error reaching Cloudinary API.' };
      }
    }

    // Gemini presence check (avoids unnecessary billable inference on health click)
    results['gemini'] = isGeminiConfigured()
      ? { status: 'ok', message: 'GEMINI_API_KEY present in server runtime.' }
      : { status: 'unconfigured', message: 'Missing: GEMINI_API_KEY' };

    res.json({
      results,
      checkedAt: new Date().toISOString(),
    });
  },
);

// Global error handler
app.use((err: Error, _req: Request, res: Response, _next: NextFunction) => {
  if (err.message === 'Origin not allowed by CORS') {
    res.status(403).json({ error: 'Origin not allowed by CORS policy.' });
    return;
  }
  console.error('Unhandled API error:', err);
  res.status(500).json({ error: 'An unexpected server error occurred.' });
});

async function startServer() {
  if (!IS_PROD) {
    const { createServer: createViteServer } = await import('vite');
    const vite = await createViteServer({
      server: { middlewareMode: true, hmr: false },
      appType: 'spa',
    });
    app.use(vite.middlewares);
  } else {
    const distPath = path.resolve(process.cwd(), 'dist');
    app.use(express.static(distPath));
    app.get('*', (_req, res) => {
      const indexFile = path.join(distPath, 'index.html');
      if (fs.existsSync(indexFile)) {
        res.sendFile(indexFile);
      } else {
        res.status(404).send('Build output missing');
      }
    });
  }

  httpServer.listen(PORT, '0.0.0.0', () => {
    console.log(`CampusSphere running on http://0.0.0.0:${PORT}`);
  });
}

startServer().catch((err) => {
  console.error('Fatal server startup error:', err);
  process.exit(1);
});
