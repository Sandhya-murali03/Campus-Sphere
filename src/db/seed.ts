import * as dotenv from 'dotenv';
import { eq } from 'drizzle-orm';
import { db, pool } from './index.ts';
import {
  campuses,
  campusPickupPoints,
  foodCategories,
  foodItems,
  restaurantMenus,
  restaurants,
} from './schema.ts';

dotenv.config();

async function seed() {
  console.log('Seeding CampusSphere PostgreSQL catalog...');

  // 1. Campuses
  const campusData = [
    {
      name: 'IIT Madras Campus',
      city: 'Chennai',
      state: 'Tamil Nadu',
      code: 'IITM',
      latitude: 12.9915,
      longitude: 80.2337,
      announcement: 'Late-night dining extended at Himalaya Food Court until 1:00 AM during quiz week.',
      requiresStudentApproval: false,
    },
    {
      name: 'NIT Tiruchirappalli',
      city: 'Tiruchirappalli',
      state: 'Tamil Nadu',
      code: 'NITT',
      latitude: 10.7589,
      longitude: 78.8132,
      announcement: 'Submit CampusFeast catering proposals at least 5 days before club symposiums.',
      requiresStudentApproval: false,
    },
  ];

  for (const c of campusData) {
    await db.insert(campuses).values(c).onConflictDoNothing({ target: campuses.code });
  }

  const allCampuses = await db.select().from(campuses);
  const iitm = allCampuses.find((c) => c.code === 'IITM') ?? allCampuses[0];
  const nitt = allCampuses.find((c) => c.code === 'NITT') ?? allCampuses[0];

  // 2. Pickup points (CampusPods)
  const existingPickups = await db.select().from(campusPickupPoints);
  if (existingPickups.length === 0) {
    await db.insert(campusPickupPoints).values([
      {
        campusId: iitm.id,
        name: 'Himalaya Mess Pod',
        zone: 'Hostel Zone North',
        instructions: 'Wait beside the covered bicycle bay opposite Himalaya main porch.',
        latitude: 12.9901,
        longitude: 80.2356,
        isVerified: true,
        isActive: true,
      },
      {
        campusId: iitm.id,
        name: 'Central Library Arcade',
        zone: 'Academic Core',
        instructions: 'Pickup rack next to the reading room portico entrance.',
        latitude: 12.9909,
        longitude: 80.2331,
        isVerified: true,
        isActive: true,
      },
      {
        campusId: iitm.id,
        name: 'Gajendra Circle Pod',
        zone: 'Main Avenue',
        instructions: 'East-side shaded bench facing the administrative block.',
        latitude: 12.9922,
        longitude: 80.2329,
        isVerified: true,
        isActive: true,
      },
      {
        campusId: iitm.id,
        name: 'Taramani Gate Pod',
        zone: 'South Campus Gate',
        instructions: 'Inside the pedestrian security lane, locker station B.',
        latitude: 12.9873,
        longitude: 80.2408,
        isVerified: true,
        isActive: true,
      },
      {
        campusId: nitt.id,
        name: 'Orion Lecture Hall Pod',
        zone: 'Academic Complex',
        instructions: 'South verandah next to the auditorium steps.',
        latitude: 10.7611,
        longitude: 78.8147,
        isVerified: true,
        isActive: true,
      },
      {
        campusId: nitt.id,
        name: 'Opal Hostel Courtyard',
        zone: 'Hostel Zone West',
        instructions: 'Collect from the shaded stone bench near the badminton court.',
        latitude: 10.7574,
        longitude: 78.8112,
        isVerified: true,
        isActive: true,
      },
    ]);
  }

  // 3. Categories
  const categoryList = [
    { name: 'South Indian', slug: 'south-indian', sortOrder: 1 },
    { name: 'Rice Bowls', slug: 'rice-bowls', sortOrder: 2 },
    { name: 'Biryani', slug: 'biryani', sortOrder: 3 },
    { name: 'Chai & Snacks', slug: 'chai-snacks', sortOrder: 4 },
    { name: 'Combos & Thalis', slug: 'combos-thalis', sortOrder: 5 },
    { name: 'Beverages', slug: 'beverages', sortOrder: 6 },
  ];
  for (const cat of categoryList) {
    await db.insert(foodCategories).values(cat).onConflictDoNothing({ target: foodCategories.slug });
  }
  const cats = await db.select().from(foodCategories);
  const catId = (slug: string) => cats.find((c) => c.slug === slug)?.id ?? cats[0].id;

  // 4. Restaurants
  const restaurantSeeds = [
    {
      campusId: iitm.id,
      name: 'Dakshin Tiffin House',
      slug: 'dakshin-tiffin-house',
      description: 'Stone-ground idlis, crisp ghee roast dosas, and fresh filter coffee prepared every morning.',
      cuisineType: 'South Indian',
      locationText: 'Himalaya Food Court, Stall 2',
      latitude: 12.9904,
      longitude: 80.2361,
      imageUrl: '/src/assets/images/dish_masala_dosa_1797676597634.jpg',
      rating: '4.65',
      ratingCount: 342,
      avgPrepMins: 14,
      minOrderAmount: 40,
      approvalStatus: 'approved' as const,
      isOpen: true,
    },
    {
      campusId: iitm.id,
      name: 'Spice Bowl Kitchen',
      slug: 'spice-bowl-kitchen',
      description: 'Protein-packed Indian grain bowls, grilled paneer platters, and homestyle dal combos built for student budgets.',
      cuisineType: 'North Indian Bowls',
      locationText: 'Academic Arcade, Ground Floor',
      latitude: 12.9918,
      longitude: 80.2321,
      imageUrl: '/src/assets/images/dish_paneer_bowl_1797676597285.jpg',
      rating: '4.52',
      ratingCount: 218,
      avgPrepMins: 18,
      minOrderAmount: 80,
      approvalStatus: 'approved' as const,
      isOpen: true,
    },
    {
      campusId: iitm.id,
      name: 'Charminar Handi',
      slug: 'charminar-handi',
      description: 'Slow-cooked dum biryanis sealed in brass handis with saffron basmati and cool mint raita.',
      cuisineType: 'Hyderabadi Biryani',
      locationText: 'Velachery Road Food Hub',
      latitude: 12.9892,
      longitude: 80.2389,
      imageUrl: '/src/assets/images/dish_hyderabadi_biryani_1797676595059.jpg',
      rating: '4.71',
      ratingCount: 486,
      avgPrepMins: 22,
      minOrderAmount: 100,
      approvalStatus: 'approved' as const,
      isOpen: true,
    },
    {
      campusId: iitm.id,
      name: 'Kulhad & Crunch',
      slug: 'kulhad-and-crunch',
      description: 'Clay-cup cardamom masala chai, hot Punjabi samosas, and evening canteen favourites.',
      cuisineType: 'Chai & Street Snacks',
      locationText: 'Gajendra Circle Pavilion',
      latitude: 12.9927,
      longitude: 80.2342,
      imageUrl: '/src/assets/images/dish_chai_samosa_1797676596112.jpg',
      rating: '4.58',
      ratingCount: 610,
      avgPrepMins: 10,
      minOrderAmount: 30,
      approvalStatus: 'approved' as const,
      isOpen: true,
    },
  ];

  for (const rest of restaurantSeeds) {
    await db.insert(restaurants).values(rest).onConflictDoNothing({ target: restaurants.slug });
  }

  const allRestaurants = await db.select().from(restaurants);
  const existingMenus = await db.select().from(restaurantMenus);

  if (existingMenus.length === 0) {
    for (const r of allRestaurants) {
      const [menu] = await db
        .insert(restaurantMenus)
        .values({
          restaurantId: r.id,
          name: 'All-Day Campus Menu',
          servingHours: '07:30 – 23:00',
          isActive: true,
        })
        .returning();

      const itemsBySlug: Record<string, Array<Omit<typeof foodItems.$inferInsert, 'restaurantId' | 'menuId'>>> = {
        'dakshin-tiffin-house': [
          {
            categoryId: catId('south-indian'),
            name: 'Crispy Masala Dosa',
            description: 'Golden fermented crepe stuffed with spiced potato bhaji, served with coconut & tomato chutneys and hot sambar.',
            price: 65,
            discountedPrice: 55,
            offerLabel: 'Morning Saver',
            dietaryType: 'veg',
            dietaryTags: ['gluten-free', 'light', 'breakfast'],
            imageUrl: '/src/assets/images/dish_masala_dosa_1797676597634.jpg',
            prepTimeMins: 10,
            rating: '4.70',
            calories: 380,
          },
          {
            categoryId: catId('south-indian'),
            name: 'Ghee Podi Idli (3 pcs)',
            description: 'Steamed rice cakes tossed with roasted lentil podi and clarified butter.',
            price: 55,
            dietaryType: 'veg',
            dietaryTags: ['steamed', 'comfort'],
            imageUrl: '/src/assets/images/dish_masala_dosa_1797676597634.jpg',
            prepTimeMins: 8,
            rating: '4.60',
            calories: 290,
          },
          {
            categoryId: catId('combos-thalis'),
            name: 'Mini South Indian Tiffin',
            description: '1 idli, 1 vada, mini masala dosa, pongal, and filter coffee.',
            price: 110,
            discountedPrice: 95,
            offerLabel: 'Student Combo',
            dietaryType: 'veg',
            dietaryTags: ['filling', 'value'],
            imageUrl: '/src/assets/images/dish_masala_dosa_1797676597634.jpg',
            prepTimeMins: 14,
            rating: '4.75',
            calories: 560,
          },
          {
            categoryId: catId('beverages'),
            name: 'Madras Filter Coffee',
            description: 'Freshly brewed degree coffee frothed in a brass dabarah.',
            price: 30,
            dietaryType: 'veg',
            dietaryTags: ['caffeinated', 'hot'],
            imageUrl: '/src/assets/images/dish_chai_samosa_1797676596112.jpg',
            prepTimeMins: 5,
            rating: '4.80',
            calories: 95,
          },
        ],
        'spice-bowl-kitchen': [
          {
            categoryId: catId('rice-bowls'),
            name: 'Charred Paneer Tikka Bowl',
            description: 'Smoky tandoori paneer over cumin basmati rice with pickled red onions, cucumber, and fresh mint chutney.',
            price: 145,
            discountedPrice: 129,
            offerLabel: '₹16 Off',
            dietaryType: 'veg',
            dietaryTags: ['high-protein', 'filling'],
            imageUrl: '/src/assets/images/dish_paneer_bowl_1797676597285.jpg',
            prepTimeMins: 15,
            rating: '4.68',
            calories: 590,
          },
          {
            categoryId: catId('rice-bowls'),
            name: 'Homestyle Rajma Chawal',
            description: 'Slow-simmered Kashmiri red kidney beans over steamed jeera rice with salad.',
            price: 90,
            dietaryType: 'vegan',
            dietaryTags: ['vegan', 'budget', 'high-fiber'],
            imageUrl: '/src/assets/images/dish_paneer_bowl_1797676597285.jpg',
            prepTimeMins: 10,
            rating: '4.52',
            calories: 470,
          },
          {
            categoryId: catId('rice-bowls'),
            name: 'Grilled Chicken Tikka Bowl',
            description: 'Herb-marinated chicken tikka over saffron rice with garlic yogurt and kachumber.',
            price: 165,
            dietaryType: 'non_veg',
            dietaryTags: ['high-protein', 'gym-friendly'],
            imageUrl: '/src/assets/images/dish_paneer_bowl_1797676597285.jpg',
            prepTimeMins: 18,
            rating: '4.61',
            calories: 620,
          },
          {
            categoryId: catId('combos-thalis'),
            name: 'Jain Paneer Meal Box',
            description: 'No-onion no-garlic creamy paneer, dal fry, 3 rotis, and steamed rice.',
            price: 135,
            dietaryType: 'jain',
            dietaryTags: ['jain', 'no-onion-garlic'],
            imageUrl: '/src/assets/images/dish_paneer_bowl_1797676597285.jpg',
            prepTimeMins: 16,
            rating: '4.45',
            calories: 540,
          },
        ],
        'charminar-handi': [
          {
            categoryId: catId('biryani'),
            name: 'Subz Dum Biryani Handi',
            description: 'Layered seasonal vegetables and long-grain basmati slow-cooked with saffron, mint, and raita.',
            price: 130,
            discountedPrice: 115,
            offerLabel: 'Campus Favourite',
            dietaryType: 'veg',
            dietaryTags: ['aromatic', 'filling'],
            imageUrl: '/src/assets/images/dish_hyderabadi_biryani_1797676595059.jpg',
            prepTimeMins: 18,
            rating: '4.62',
            calories: 610,
          },
          {
            categoryId: catId('biryani'),
            name: 'Hyderabadi Chicken Dum Biryani',
            description: 'Tender spiced chicken sealed under saffron basmati, topped with crisp birista and served with cucumber raita.',
            price: 180,
            discountedPrice: 159,
            offerLabel: '₹21 Off',
            dietaryType: 'non_veg',
            dietaryTags: ['high-protein', 'spicy'],
            imageUrl: '/src/assets/images/dish_hyderabadi_biryani_1797676595059.jpg',
            prepTimeMins: 20,
            rating: '4.82',
            calories: 720,
          },
          {
            categoryId: catId('biryani'),
            name: 'Paneer 65 Biryani',
            description: 'Crispy spiced paneer bites tossed into fragrant biryani rice.',
            price: 155,
            dietaryType: 'veg',
            dietaryTags: ['spicy', 'popular'],
            imageUrl: '/src/assets/images/dish_hyderabadi_biryani_1797676595059.jpg',
            prepTimeMins: 18,
            rating: '4.59',
            calories: 680,
          },
        ],
        'kulhad-and-crunch': [
          {
            categoryId: catId('chai-snacks'),
            name: 'Kulhad Masala Chai & 2 Samosas',
            description: 'Cardamom-ginger tea served in earthen cups alongside flaky potato samosas and mint chutney.',
            price: 55,
            discountedPrice: 45,
            offerLabel: 'Evening Duo',
            dietaryType: 'veg',
            dietaryTags: ['budget', 'evening-snack'],
            imageUrl: '/src/assets/images/dish_chai_samosa_1797676596112.jpg',
            prepTimeMins: 7,
            rating: '4.78',
            calories: 360,
          },
          {
            categoryId: catId('chai-snacks'),
            name: 'Bun Maska & Cutting Chai',
            description: 'Warm toasted sweet bun slathered with salted butter and a brisk cutting chai.',
            price: 40,
            dietaryType: 'veg',
            dietaryTags: ['budget', 'quick-bite'],
            imageUrl: '/src/assets/images/dish_chai_samosa_1797676596112.jpg',
            prepTimeMins: 5,
            rating: '4.64',
            calories: 280,
          },
          {
            categoryId: catId('beverages'),
            name: 'Iced Ginger Lemon Tea',
            description: 'Freshly brewed Assam tea chilled with lime juice and crushed ginger.',
            price: 35,
            dietaryType: 'vegan',
            dietaryTags: ['vegan', 'refreshing'],
            imageUrl: '/src/assets/images/dish_chai_samosa_1797676596112.jpg',
            prepTimeMins: 4,
            rating: '4.50',
            calories: 85,
          },
        ],
      };

      const rows = itemsBySlug[r.slug] ?? [];
      if (rows.length > 0) {
        await db.insert(foodItems).values(
          rows.map((item) => ({
            ...item,
            restaurantId: r.id,
            menuId: menu.id,
          })),
        );
      }
    }
  }

  console.log('Seed complete. Verified campuses:', allCampuses.length, 'restaurants:', (await db.select().from(restaurants)).length);
}

seed()
  .catch((err) => {
    console.error('Seed failed:', err);
    process.exitCode = 1;
  })
  .finally(async () => {
    await pool.end();
  });
