import { relations } from 'drizzle-orm';
import {
  boolean,
  doublePrecision,
  index,
  integer,
  jsonb,
  numeric,
  pgEnum,
  pgTable,
  serial,
  text,
  timestamp,
  uniqueIndex,
} from 'drizzle-orm/pg-core';

// Enums
export const userRoleEnum = pgEnum('user_role', [
  'student',
  'restaurant_partner',
  'campus_admin',
  'delivery_partner',
  'super_admin',
]);

export const approvalStatusEnum = pgEnum('approval_status', [
  'pending',
  'approved',
  'rejected',
]);

export const groupDealStatusEnum = pgEnum('group_deal_status', [
  'requested',
  'approved',
  'active',
  'threshold_reached',
  'expired',
  'cancelled',
]);

export const orderStatusEnum = pgEnum('order_status', [
  'pending',
  'accepted',
  'preparing',
  'ready_for_pickup',
  'picked_up',
  'out_for_delivery',
  'delivered',
  'cancelled',
]);

export const paymentStatusEnum = pgEnum('payment_status', [
  'unpaid',
  'pending_gateway',
  'paid',
  'failed',
  'refunded',
]);

export const deliveryStatusEnum = pgEnum('delivery_status', [
  'assigned',
  'accepted',
  'rejected',
  'picked_up',
  'out_for_delivery',
  'delivered',
]);

export const eventStatusEnum = pgEnum('event_status', [
  'draft',
  'submitted',
  'quoted',
  'approved',
  'rejected',
  'completed',
]);

export const dietaryTypeEnum = pgEnum('dietary_type', ['veg', 'non_veg', 'vegan', 'jain']);

// 1. Campuses
export const campuses = pgTable('campuses', {
  id: serial('id').primaryKey(),
  name: text('name').notNull(),
  city: text('city').notNull(),
  state: text('state').notNull(),
  code: text('code').notNull().unique(),
  latitude: doublePrecision('latitude').notNull(),
  longitude: doublePrecision('longitude').notNull(),
  announcement: text('announcement'),
  requiresStudentApproval: boolean('requires_student_approval').default(false).notNull(),
  createdAt: timestamp('created_at').defaultNow().notNull(),
});

// 2. Users (linked atomically to Firebase Auth UID)
export const users = pgTable(
  'users',
  {
    id: serial('id').primaryKey(),
    uid: text('uid').notNull().unique(),
    email: text('email').notNull().unique(),
    fullName: text('full_name').notNull(),
    phone: text('phone'),
    avatarUrl: text('avatar_url'),
    role: userRoleEnum('role').default('student').notNull(),
    campusId: integer('campus_id').references(() => campuses.id),
    emailVerified: boolean('email_verified').default(false).notNull(),
    isActive: boolean('is_active').default(true).notNull(),
    createdAt: timestamp('created_at').defaultNow().notNull(),
    updatedAt: timestamp('updated_at').defaultNow().notNull(),
  },
  (table) => [index('idx_users_campus').on(table.campusId), index('idx_users_role').on(table.role)],
);

// 3. Student Profiles
export const studentProfiles = pgTable('student_profiles', {
  id: serial('id').primaryKey(),
  userId: integer('user_id')
    .references(() => users.id, { onDelete: 'cascade' })
    .notNull()
    .unique(),
  collegeName: text('college_name').notNull(),
  department: text('department').notNull(),
  yearOfStudy: integer('year_of_study').notNull(),
  monthlyFoodBudget: integer('monthly_food_budget').default(4500).notNull(),
  dietaryPreference: text('dietary_preference').default('veg').notNull(),
  savedAddress: text('saved_address'),
  preferredPickupPointId: integer('preferred_pickup_point_id'),
  approvalStatus: approvalStatusEnum('approval_status').default('approved').notNull(),
  updatedAt: timestamp('updated_at').defaultNow().notNull(),
});

// 4. Campus Pickup Points (CampusPods)
export const campusPickupPoints = pgTable(
  'campus_pickup_points',
  {
    id: serial('id').primaryKey(),
    campusId: integer('campus_id')
      .references(() => campuses.id, { onDelete: 'cascade' })
      .notNull(),
    name: text('name').notNull(),
    zone: text('zone').notNull(),
    instructions: text('instructions').notNull(),
    latitude: doublePrecision('latitude').notNull(),
    longitude: doublePrecision('longitude').notNull(),
    isVerified: boolean('is_verified').default(false).notNull(),
    isActive: boolean('is_active').default(true).notNull(),
    createdAt: timestamp('created_at').defaultNow().notNull(),
  },
  (table) => [index('idx_pickup_campus').on(table.campusId)],
);

// 5. Restaurants
export const restaurants = pgTable(
  'restaurants',
  {
    id: serial('id').primaryKey(),
    campusId: integer('campus_id')
      .references(() => campuses.id, { onDelete: 'cascade' })
      .notNull(),
    ownerUserId: integer('owner_user_id').references(() => users.id, { onDelete: 'set null' }),
    name: text('name').notNull(),
    slug: text('slug').notNull().unique(),
    description: text('description').notNull(),
    cuisineType: text('cuisine_type').notNull(),
    locationText: text('location_text').notNull(),
    latitude: doublePrecision('latitude').notNull(),
    longitude: doublePrecision('longitude').notNull(),
    imageUrl: text('image_url'),
    rating: numeric('rating', { precision: 3, scale: 2 }).default('4.40').notNull(),
    ratingCount: integer('rating_count').default(0).notNull(),
    avgPrepMins: integer('avg_prep_mins').default(20).notNull(),
    minOrderAmount: integer('min_order_amount').default(60).notNull(),
    approvalStatus: approvalStatusEnum('approval_status').default('pending').notNull(),
    isOpen: boolean('is_open').default(true).notNull(),
    createdAt: timestamp('created_at').defaultNow().notNull(),
  },
  (table) => [index('idx_restaurants_campus').on(table.campusId)],
);

// 6. Restaurant Menus
export const restaurantMenus = pgTable('restaurant_menus', {
  id: serial('id').primaryKey(),
  restaurantId: integer('restaurant_id')
    .references(() => restaurants.id, { onDelete: 'cascade' })
    .notNull(),
  name: text('name').notNull(),
  servingHours: text('serving_hours').default('08:00 – 22:00').notNull(),
  isActive: boolean('is_active').default(true).notNull(),
  createdAt: timestamp('created_at').defaultNow().notNull(),
});

// 7. Food Categories
export const foodCategories = pgTable('food_categories', {
  id: serial('id').primaryKey(),
  name: text('name').notNull().unique(),
  slug: text('slug').notNull().unique(),
  sortOrder: integer('sort_order').default(0).notNull(),
});

// 8. Food Items
export const foodItems = pgTable(
  'food_items',
  {
    id: serial('id').primaryKey(),
    restaurantId: integer('restaurant_id')
      .references(() => restaurants.id, { onDelete: 'cascade' })
      .notNull(),
    menuId: integer('menu_id').references(() => restaurantMenus.id, { onDelete: 'set null' }),
    categoryId: integer('category_id')
      .references(() => foodCategories.id, { onDelete: 'restrict' })
      .notNull(),
    name: text('name').notNull(),
    description: text('description').notNull(),
    price: integer('price').notNull(), // INR whole rupees
    discountedPrice: integer('discounted_price'),
    offerLabel: text('offer_label'),
    dietaryType: dietaryTypeEnum('dietary_type').default('veg').notNull(),
    dietaryTags: jsonb('dietary_tags').$type<string[]>().default([]).notNull(),
    imageUrl: text('image_url'),
    isAvailable: boolean('is_available').default(true).notNull(),
    prepTimeMins: integer('prep_time_mins').default(15).notNull(),
    rating: numeric('rating', { precision: 3, scale: 2 }).default('4.40').notNull(),
    calories: integer('calories'),
    createdAt: timestamp('created_at').defaultNow().notNull(),
    updatedAt: timestamp('updated_at').defaultNow().notNull(),
  },
  (table) => [
    index('idx_food_restaurant').on(table.restaurantId),
    index('idx_food_category').on(table.categoryId),
    index('idx_food_price').on(table.price),
  ],
);

// 9. CrowdCrave Group Deals
export const groupDeals = pgTable(
  'group_deals',
  {
    id: serial('id').primaryKey(),
    campusId: integer('campus_id')
      .references(() => campuses.id, { onDelete: 'cascade' })
      .notNull(),
    restaurantId: integer('restaurant_id')
      .references(() => restaurants.id, { onDelete: 'cascade' })
      .notNull(),
    foodItemId: integer('food_item_id').references(() => foodItems.id, { onDelete: 'set null' }),
    createdByUserId: integer('created_by_user_id')
      .references(() => users.id, { onDelete: 'set null' })
      .notNull(),
    title: text('title').notNull(),
    description: text('description').notNull(),
    discountPercent: integer('discount_percent').notNull(),
    minParticipants: integer('min_participants').notNull(),
    currentParticipants: integer('current_participants').default(0).notNull(),
    originalPrice: integer('original_price').notNull(),
    status: groupDealStatusEnum('status').default('requested').notNull(),
    restaurantApproved: boolean('restaurant_approved').default(false).notNull(),
    inviteCode: text('invite_code').notNull().unique(),
    expiresAt: timestamp('expires_at').notNull(),
    createdAt: timestamp('created_at').defaultNow().notNull(),
    updatedAt: timestamp('updated_at').defaultNow().notNull(),
  },
  (table) => [
    index('idx_group_deals_campus').on(table.campusId),
    index('idx_group_deals_status').on(table.status),
    index('idx_group_deals_restaurant').on(table.restaurantId),
  ],
);

// 10. Group Deal Participants (unique per deal + user)
export const groupDealParticipants = pgTable(
  'group_deal_participants',
  {
    id: serial('id').primaryKey(),
    groupDealId: integer('group_deal_id')
      .references(() => groupDeals.id, { onDelete: 'cascade' })
      .notNull(),
    userId: integer('user_id')
      .references(() => users.id, { onDelete: 'cascade' })
      .notNull(),
    hasOrdered: boolean('has_ordered').default(false).notNull(),
    joinedAt: timestamp('joined_at').defaultNow().notNull(),
  },
  (table) => [uniqueIndex('uniq_deal_participant').on(table.groupDealId, table.userId)],
);

// 11. Orders
export const orders = pgTable(
  'orders',
  {
    id: serial('id').primaryKey(),
    orderCode: text('order_code').notNull().unique(),
    userId: integer('user_id')
      .references(() => users.id, { onDelete: 'restrict' })
      .notNull(),
    restaurantId: integer('restaurant_id')
      .references(() => restaurants.id, { onDelete: 'restrict' })
      .notNull(),
    campusId: integer('campus_id')
      .references(() => campuses.id, { onDelete: 'restrict' })
      .notNull(),
    pickupPointId: integer('pickup_point_id').references(() => campusPickupPoints.id, {
      onDelete: 'set null',
    }),
    groupDealId: integer('group_deal_id').references(() => groupDeals.id, {
      onDelete: 'set null',
    }),
    status: orderStatusEnum('status').default('pending').notNull(),
    paymentStatus: paymentStatusEnum('payment_status').default('unpaid').notNull(),
    subtotal: integer('subtotal').notNull(),
    discountAmount: integer('discount_amount').default(0).notNull(),
    taxAmount: integer('tax_amount').default(0).notNull(),
    deliveryFee: integer('delivery_fee').default(0).notNull(),
    totalAmount: integer('total_amount').notNull(),
    notes: text('notes'),
    estimatedReadyAt: timestamp('estimated_ready_at'),
    deliveredAt: timestamp('delivered_at'),
    createdAt: timestamp('created_at').defaultNow().notNull(),
    updatedAt: timestamp('updated_at').defaultNow().notNull(),
  },
  (table) => [
    index('idx_orders_user').on(table.userId),
    index('idx_orders_restaurant').on(table.restaurantId),
    index('idx_orders_campus').on(table.campusId),
    index('idx_orders_status').on(table.status),
  ],
);

// 12. Order Items
export const orderItems = pgTable(
  'order_items',
  {
    id: serial('id').primaryKey(),
    orderId: integer('order_id')
      .references(() => orders.id, { onDelete: 'cascade' })
      .notNull(),
    foodItemId: integer('food_item_id')
      .references(() => foodItems.id, { onDelete: 'restrict' })
      .notNull(),
    itemName: text('item_name').notNull(),
    unitPrice: integer('unit_price').notNull(),
    quantity: integer('quantity').notNull(),
    lineTotal: integer('line_total').notNull(),
  },
  (table) => [index('idx_order_items_order').on(table.orderId)],
);

// 13. Payments (Razorpay Test Mode / server-verified)
export const payments = pgTable(
  'payments',
  {
    id: serial('id').primaryKey(),
    orderId: integer('order_id')
      .references(() => orders.id, { onDelete: 'cascade' })
      .notNull()
      .unique(),
    userId: integer('user_id')
      .references(() => users.id, { onDelete: 'restrict' })
      .notNull(),
    provider: text('provider').default('razorpay').notNull(),
    providerOrderId: text('provider_order_id').unique(),
    providerPaymentId: text('provider_payment_id').unique(),
    signatureVerified: boolean('signature_verified').default(false).notNull(),
    amountPaise: integer('amount_paise').notNull(),
    currency: text('currency').default('INR').notNull(),
    status: paymentStatusEnum('status').default('unpaid').notNull(),
    refundId: text('refund_id'),
    metadata: jsonb('metadata').$type<Record<string, unknown>>().default({}).notNull(),
    createdAt: timestamp('created_at').defaultNow().notNull(),
    updatedAt: timestamp('updated_at').defaultNow().notNull(),
  },
  (table) => [index('idx_payments_user').on(table.userId)],
);

// 14. Delivery Assignments
export const deliveryAssignments = pgTable(
  'delivery_assignments',
  {
    id: serial('id').primaryKey(),
    orderId: integer('order_id')
      .references(() => orders.id, { onDelete: 'cascade' })
      .notNull()
      .unique(),
    deliveryPartnerId: integer('delivery_partner_id').references(() => users.id, {
      onDelete: 'set null',
    }),
    status: deliveryStatusEnum('status').default('assigned').notNull(),
    isSharingLocation: boolean('is_sharing_location').default(false).notNull(),
    acceptedAt: timestamp('accepted_at'),
    deliveredAt: timestamp('delivered_at'),
    updatedAt: timestamp('updated_at').defaultNow().notNull(),
  },
  (table) => [index('idx_delivery_partner').on(table.deliveryPartnerId)],
);

// 15. Delivery Locations (Real GPS coordinates only)
export const deliveryLocations = pgTable(
  'delivery_locations',
  {
    id: serial('id').primaryKey(),
    orderId: integer('order_id')
      .references(() => orders.id, { onDelete: 'cascade' })
      .notNull(),
    deliveryPartnerId: integer('delivery_partner_id')
      .references(() => users.id, { onDelete: 'cascade' })
      .notNull(),
    latitude: doublePrecision('latitude').notNull(),
    longitude: doublePrecision('longitude').notNull(),
    accuracyMeters: doublePrecision('accuracy_meters'),
    heading: doublePrecision('heading'),
    recordedAt: timestamp('recorded_at').defaultNow().notNull(),
  },
  (table) => [index('idx_delivery_loc_order').on(table.orderId, table.recordedAt)],
);

// 16. Events (CampusFeast)
export const events = pgTable(
  'events',
  {
    id: serial('id').primaryKey(),
    campusId: integer('campus_id')
      .references(() => campuses.id, { onDelete: 'cascade' })
      .notNull(),
    organizerUserId: integer('organizer_user_id')
      .references(() => users.id, { onDelete: 'restrict' })
      .notNull(),
    name: text('name').notNull(),
    description: text('description').notNull(),
    venue: text('venue').notNull(),
    eventDate: timestamp('event_date').notNull(),
    expectedAttendance: integer('expected_attendance').notNull(),
    vegRatioPercent: integer('veg_ratio_percent').default(70).notNull(),
    budgetPerStudent: integer('budget_per_student').notNull(),
    foodCategories: jsonb('food_categories').$type<string[]>().default([]).notNull(),
    estimatedQuantityBreakdown: jsonb('estimated_quantity_breakdown')
      .$type<Record<string, number>>()
      .default({})
      .notNull(),
    estimatedTotalCost: integer('estimated_total_cost').notNull(),
    calculationSummary: text('calculation_summary').notNull(),
    status: eventStatusEnum('status').default('submitted').notNull(),
    adminNotes: text('admin_notes'),
    createdAt: timestamp('created_at').defaultNow().notNull(),
    updatedAt: timestamp('updated_at').defaultNow().notNull(),
  },
  (table) => [index('idx_events_campus').on(table.campusId), index('idx_events_status').on(table.status)],
);

// 17. Event Food Requests (Restaurant Quotations)
export const eventFoodRequests = pgTable(
  'event_food_requests',
  {
    id: serial('id').primaryKey(),
    eventId: integer('event_id')
      .references(() => events.id, { onDelete: 'cascade' })
      .notNull(),
    restaurantId: integer('restaurant_id')
      .references(() => restaurants.id, { onDelete: 'cascade' })
      .notNull(),
    quotedTotalCost: integer('quoted_total_cost'),
    quotationNotes: text('quotation_notes'),
    status: approvalStatusEnum('status').default('pending').notNull(),
    createdAt: timestamp('created_at').defaultNow().notNull(),
    updatedAt: timestamp('updated_at').defaultNow().notNull(),
  },
  (table) => [uniqueIndex('uniq_event_restaurant').on(table.eventId, table.restaurantId)],
);

// 18. Notifications
export const notifications = pgTable(
  'notifications',
  {
    id: serial('id').primaryKey(),
    userId: integer('user_id')
      .references(() => users.id, { onDelete: 'cascade' })
      .notNull(),
    title: text('title').notNull(),
    body: text('body').notNull(),
    type: text('type').default('general').notNull(),
    linkPath: text('link_path'),
    isRead: boolean('is_read').default(false).notNull(),
    createdAt: timestamp('created_at').defaultNow().notNull(),
  },
  (table) => [index('idx_notifications_user').on(table.userId, table.isRead)],
);

// 19. Reviews
export const reviews = pgTable(
  'reviews',
  {
    id: serial('id').primaryKey(),
    userId: integer('user_id')
      .references(() => users.id, { onDelete: 'cascade' })
      .notNull(),
    restaurantId: integer('restaurant_id')
      .references(() => restaurants.id, { onDelete: 'cascade' })
      .notNull(),
    orderId: integer('order_id').references(() => orders.id, { onDelete: 'set null' }),
    rating: integer('rating').notNull(),
    comment: text('comment').notNull(),
    createdAt: timestamp('created_at').defaultNow().notNull(),
  },
  (table) => [index('idx_reviews_restaurant').on(table.restaurantId)],
);

// 20. Saved Foods (BudgetBite Favourites)
export const savedFoods = pgTable(
  'saved_foods',
  {
    id: serial('id').primaryKey(),
    userId: integer('user_id')
      .references(() => users.id, { onDelete: 'cascade' })
      .notNull(),
    foodItemId: integer('food_item_id')
      .references(() => foodItems.id, { onDelete: 'cascade' })
      .notNull(),
    createdAt: timestamp('created_at').defaultNow().notNull(),
  },
  (table) => [uniqueIndex('uniq_saved_food').on(table.userId, table.foodItemId)],
);

// 21. Audit Logs
export const auditLogs = pgTable(
  'audit_logs',
  {
    id: serial('id').primaryKey(),
    actorUserId: integer('actor_user_id').references(() => users.id, { onDelete: 'set null' }),
    action: text('action').notNull(),
    entityType: text('entity_type').notNull(),
    entityId: text('entity_id').notNull(),
    details: jsonb('details').$type<Record<string, unknown>>().default({}).notNull(),
    createdAt: timestamp('created_at').defaultNow().notNull(),
  },
  (table) => [index('idx_audit_entity').on(table.entityType, table.entityId)],
);

// Relations
export const campusesRelations = relations(campuses, ({ many }) => ({
  users: many(users),
  pickupPoints: many(campusPickupPoints),
  restaurants: many(restaurants),
  events: many(events),
}));

export const usersRelations = relations(users, ({ one, many }) => ({
  campus: one(campuses, { fields: [users.campusId], references: [campuses.id] }),
  studentProfile: one(studentProfiles, { fields: [users.id], references: [studentProfiles.userId] }),
  orders: many(orders),
  notifications: many(notifications),
  savedFoods: many(savedFoods),
}));

export const restaurantsRelations = relations(restaurants, ({ one, many }) => ({
  campus: one(campuses, { fields: [restaurants.campusId], references: [campuses.id] }),
  owner: one(users, { fields: [restaurants.ownerUserId], references: [users.id] }),
  menus: many(restaurantMenus),
  foodItems: many(foodItems),
  groupDeals: many(groupDeals),
  reviews: many(reviews),
}));

export const ordersRelations = relations(orders, ({ one, many }) => ({
  user: one(users, { fields: [orders.userId], references: [users.id] }),
  restaurant: one(restaurants, { fields: [orders.restaurantId], references: [restaurants.id] }),
  pickupPoint: one(campusPickupPoints, {
    fields: [orders.pickupPointId],
    references: [campusPickupPoints.id],
  }),
  items: many(orderItems),
  payment: one(payments, { fields: [orders.id], references: [payments.orderId] }),
  delivery: one(deliveryAssignments, {
    fields: [orders.id],
    references: [deliveryAssignments.orderId],
  }),
}));
