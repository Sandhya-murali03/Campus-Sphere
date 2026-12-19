export type UserRole =
  | 'student'
  | 'restaurant_partner'
  | 'campus_admin'
  | 'delivery_partner'
  | 'super_admin';

export interface Campus {
  id: number;
  name: string;
  city: string;
  state: string;
  code: string;
  latitude: number;
  longitude: number;
  announcement: string | null;
  requiresStudentApproval: boolean;
}

export interface PickupPoint {
  id: number;
  campusId: number;
  name: string;
  zone: string;
  instructions: string;
  latitude: number;
  longitude: number;
  isVerified: boolean;
  isActive: boolean;
}

export interface FoodCategory {
  id: number;
  name: string;
  slug: string;
  sortOrder: number;
}

export interface Restaurant {
  id: number;
  campusId: number;
  ownerUserId: number | null;
  name: string;
  slug: string;
  description: string;
  cuisineType: string;
  locationText: string;
  latitude: number;
  longitude: number;
  imageUrl: string | null;
  rating: string;
  ratingCount: number;
  avgPrepMins: number;
  minOrderAmount: number;
  approvalStatus: 'pending' | 'approved' | 'rejected';
  isOpen: boolean;
}

export interface FoodItem {
  id: number;
  restaurantId: number;
  categoryId: number;
  name: string;
  description: string;
  price: number;
  discountedPrice: number | null;
  effectivePrice: number;
  savings?: number;
  matchScore?: number;
  offerLabel: string | null;
  dietaryType: 'veg' | 'non_veg' | 'vegan' | 'jain';
  dietaryTags: string[];
  imageUrl: string | null;
  isAvailable: boolean;
  prepTimeMins: number;
  rating: string;
  calories: number | null;
  restaurantName: string;
  restaurantIsOpen?: boolean;
  categoryName: string;
}

export interface DbUser {
  id: number;
  uid: string;
  email: string;
  fullName: string;
  phone: string | null;
  avatarUrl: string | null;
  role: UserRole;
  campusId: number | null;
  emailVerified: boolean;
  createdAt: string;
}

export interface StudentProfile {
  id: number;
  userId: number;
  collegeName: string;
  department: string;
  yearOfStudy: number;
  monthlyFoodBudget: number;
  dietaryPreference: 'all' | 'veg' | 'non_veg' | 'vegan' | 'jain';
  savedAddress: string | null;
  preferredPickupPointId: number | null;
  approvalStatus: 'pending' | 'approved' | 'rejected';
}

export interface GroupDeal {
  id: number;
  campusId: number;
  restaurantId: number;
  foodItemId: number | null;
  createdByUserId: number;
  title: string;
  description: string;
  discountPercent: number;
  minParticipants: number;
  currentParticipants: number;
  originalPrice: number;
  discountedPrice: number | null;
  status: 'requested' | 'approved' | 'active' | 'threshold_reached' | 'expired' | 'cancelled';
  restaurantApproved: boolean;
  inviteCode: string;
  expiresAt: string;
  restaurantName: string;
  restaurantImage: string | null;
  hasJoined: boolean;
}

export interface LiveLocation {
  orderId: number;
  latitude: number;
  longitude: number;
  accuracyMeters: number | null;
  heading: number | null;
  recordedAt: string;
  distanceKm?: number | null;
  etaMinutes?: number | null;
}

export interface OrderItemRecord {
  id: number;
  orderId: number;
  foodItemId: number;
  itemName: string;
  unitPrice: number;
  quantity: number;
  lineTotal: number;
}

export interface OrderRecord {
  id: number;
  orderCode: string;
  userId: number;
  restaurantId: number;
  campusId: number;
  pickupPointId: number | null;
  groupDealId: number | null;
  status:
    | 'pending'
    | 'accepted'
    | 'preparing'
    | 'ready_for_pickup'
    | 'picked_up'
    | 'out_for_delivery'
    | 'delivered'
    | 'cancelled';
  paymentStatus: 'unpaid' | 'pending_gateway' | 'paid' | 'failed' | 'refunded';
  subtotal: number;
  discountAmount: number;
  taxAmount: number;
  deliveryFee: number;
  totalAmount: number;
  notes: string | null;
  createdAt: string;
  restaurantName: string;
  pickupPoint: PickupPoint | null;
  items: OrderItemRecord[];
  delivery: {
    id: number;
    deliveryPartnerId: number | null;
    status: string;
    isSharingLocation: boolean;
  } | null;
  latestLocation: LiveLocation | null;
}

export interface EventRecord {
  id: number;
  campusId: number;
  name: string;
  description: string;
  venue: string;
  eventDate: string;
  expectedAttendance: number;
  vegRatioPercent: number;
  budgetPerStudent: number;
  foodCategories: string[];
  estimatedQuantityBreakdown: Record<string, number>;
  estimatedTotalCost: number;
  calculationSummary: string;
  status: 'draft' | 'submitted' | 'quoted' | 'approved' | 'rejected' | 'completed';
  adminNotes: string | null;
  quotations: Array<{
    id: number;
    restaurantId: number;
    restaurantName: string;
    quotedTotalCost: number | null;
    quotationNotes: string | null;
    status: string;
  }>;
}

export interface NotificationRecord {
  id: number;
  title: string;
  body: string;
  type: string;
  linkPath: string | null;
  isRead: boolean;
  createdAt: string;
}

export interface CartItem {
  foodItem: FoodItem;
  quantity: number;
}
