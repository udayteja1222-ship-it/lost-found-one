import { count } from 'drizzle-orm';
import { db } from './index.ts';
import {
  agentActivities,
  aiMatches,
  auditLogs,
  campusLocations,
  foundItems,
  itemCategories,
  lostItems,
  notifications,
  recoveryRequests,
  users,
  verificationQuestions,
} from './schema.ts';

let seedPromise: Promise<void> | null = null;
let seeded = false;

export async function ensureDatabaseSeeded(): Promise<void> {
  if (seeded) return;
  if (seedPromise) return seedPromise;

  seedPromise = (async () => {
    try {
      const [{ value: locCount }] = await db.select({ value: count() }).from(campusLocations);
      if (locCount > 0) {
        seeded = true;
        return;
      }

      // 1. Seed Categories
      await db
        .insert(itemCategories)
        .values([
          { name: 'ID Cards', description: 'Student, faculty, and building access IDs' },
          { name: 'Mobile Phones', description: 'Smartphones and cellular devices' },
          { name: 'Laptops', description: 'Laptops, tablets, and ultrabooks' },
          { name: 'Wallets', description: 'Leather wallets, cardholders, and purses' },
          { name: 'Books', description: 'Textbooks, lab manuals, and notebooks' },
          { name: 'Bags', description: 'Backpacks, laptop sleeves, and totes' },
          { name: 'Watches', description: 'Smartwatches and analog wristwatches' },
          { name: 'Keys', description: 'Dorm keys, fobs, and lanyards' },
          { name: 'Electronics', description: 'Earbuds, chargers, calculators, and drives' },
          { name: 'Accessories', description: 'Glasses, water bottles, umbrellas' },
          { name: 'Other', description: 'Miscellaneous personal belongings' },
        ])
        .onConflictDoNothing();

      // 2. Seed Campus Locations
      const insertedLocations = await db
        .insert(campusLocations)
        .values([
          {
            name: 'Central Science Library',
            buildingCode: 'LIB-01',
            zone: 'Central Campus',
            latitude: 37.8722,
            longitude: -122.2595,
            description: 'Main 4-floor study library and reading atrium',
          },
          {
            name: 'Near Main Library Plaza',
            buildingCode: 'LIB-02',
            zone: 'Central Campus',
            latitude: 37.8725,
            longitude: -122.2591,
            description: 'Outdoor stone benches and coffee kiosk outside the library entrance',
          },
          {
            name: 'Engineering Hall North',
            buildingCode: 'ENG-104',
            zone: 'Engineering Wing',
            latitude: 37.8741,
            longitude: -122.2582,
            description: 'Lecture halls, robotics lab, and second-floor study lounge',
          },
          {
            name: 'Student Union Commons',
            buildingCode: 'SUC-01',
            zone: 'Student Commons',
            latitude: 37.8698,
            longitude: -122.2597,
            description: 'Dining hall, bookstore, and student organization offices',
          },
          {
            name: 'Campus Recreation Center',
            buildingCode: 'REC-02',
            zone: 'North Quad',
            latitude: 37.8754,
            longitude: -122.2612,
            description: 'Gymnasium lockers, climbing wall, and track foyer',
          },
          {
            name: 'Biotech Innovation Atrium',
            buildingCode: 'BIO-201',
            zone: 'Engineering Wing',
            latitude: 37.8736,
            longitude: -122.2571,
            description: 'Wet labs and collaborative glass study pods',
          },
          {
            name: 'North Quad Café',
            buildingCode: 'NQC-01',
            zone: 'North Quad',
            latitude: 37.8749,
            longitude: -122.2602,
            description: 'Patio tables and indoor espresso counter',
          },
          {
            name: 'Campus Security & Property Desk',
            buildingCode: 'SEC-01',
            zone: 'Central Campus',
            latitude: 37.8716,
            longitude: -122.2599,
            description: '24/7 central campus custody and verified item pickup window',
          },
        ])
        .returning();

      const locByName = new Map(insertedLocations.map((l) => [l.name, l]));

      // 3. Seed Sample Users
      const insertedUsers = await db
        .insert(users)
        .values([
          {
            uid: 'seed-student-maya',
            email: 'maya.lin@campus.edu',
            fullName: 'Maya Lin',
            role: 'student',
            campusId: 'STU-2026-419',
            department: 'Computer Science',
            emailVerified: true,
          },
          {
            uid: 'seed-faculty-julian',
            email: 'j.vance@campus.edu',
            fullName: 'Dr. Julian Vance',
            role: 'faculty',
            campusId: 'FAC-1082',
            department: 'Electrical Engineering',
            emailVerified: true,
          },
          {
            uid: 'seed-admin-security',
            email: 'security@campus.edu',
            fullName: 'Campus Property Coordinator',
            role: 'admin',
            campusId: 'ADM-001',
            department: 'Campus Safety & Operations',
            emailVerified: true,
          },
        ])
        .returning();

      const maya = insertedUsers[0];
      const julian = insertedUsers[1];
      const admin = insertedUsers[2];

      const dec9Morning = new Date('2026-12-09T10:15:00Z');
      const dec9Afternoon = new Date('2026-12-09T12:40:00Z');
      const dec8Afternoon = new Date('2026-12-08T15:30:00Z');
      const dec8Evening = new Date('2026-12-08T17:10:00Z');
      const dec7Day = new Date('2026-12-07T14:00:00Z');
      const dec7Later = new Date('2026-12-07T16:20:00Z');

      // 4. Seed Lost Items
      const insertedLost = await db
        .insert(lostItems)
        .values([
          {
            userId: maya.id,
            itemName: 'Black commuter backpack',
            category: 'Bags',
            description:
              'Matte black technical nylon backpack with gunmetal diagonal front zipper, navy side tag, and insulated water bottle sleeve.',
            privateDetails:
              'Inside small top pocket: silver SanDisk 128GB flash drive and a blue Moleskine notebook with CS-188 notes on page 1.',
            imageUrl: '/src/assets/images/item_black_backpack_1796891854132.jpg',
            imageAnalysis: {
              detectedCategory: 'Bags',
              primaryColors: ['black', 'navy'],
              brandOrMarkings: 'Small navy woven side tag, gunmetal zippers',
              materialAndShape: 'Structured matte ballistic nylon commuter pack',
              distinctiveFeatures: ['diagonal front zip', 'side bottle pocket', 'navy woven tag'],
              summary: 'Matte black nylon backpack with diagonal front pocket and navy woven tab.',
              analysisMode: 'heuristic_fallback',
            },
            lastSeenAt: dec9Morning,
            locationId: locByName.get('Central Science Library')?.id,
            locationText: 'Central Science Library',
            contactPreference: 'in_app',
            status: 'Verification Pending',
          },
          {
            userId: julian.id,
            itemName: 'Silver 14-inch aluminum ultrabook',
            category: 'Laptops',
            description:
              'Silver aluminum 14-inch laptop with dark charcoal felt protective sleeve left in study pod.',
            privateDetails:
              'Asset tag #EE-4409 on bottom chassis; desktop wallpaper shows a circuit schematic.',
            imageUrl: '/src/assets/images/item_silver_laptop_1796891853858.jpg',
            imageAnalysis: {
              detectedCategory: 'Laptops',
              primaryColors: ['silver', 'charcoal'],
              brandOrMarkings: 'Minimalist metallic chassis with charcoal felt sleeve',
              materialAndShape: '14-inch anodized aluminum laptop',
              distinctiveFeatures: ['charcoal felt sleeve', 'HDMI and SD slot'],
              summary: 'Silver aluminum ultrabook paired with dark gray felt sleeve.',
              analysisMode: 'heuristic_fallback',
            },
            lastSeenAt: dec8Afternoon,
            locationId: locByName.get('Engineering Hall North')?.id,
            locationText: 'Engineering Hall North',
            contactPreference: 'email',
            status: 'Matching',
          },
          {
            userId: maya.id,
            itemName: 'Espresso brown leather bifold wallet',
            category: 'Wallets',
            description:
              'Full-grain dark brown leather bifold wallet lost near the Student Union seating area.',
            privateDetails:
              'Contains student transit pass ending in 8821 and a folded receipt from North Quad Café.',
            imageUrl: '/src/assets/images/item_leather_wallet_1796891854852.jpg',
            imageAnalysis: {
              detectedCategory: 'Wallets',
              primaryColors: ['brown'],
              brandOrMarkings: 'Full-grain pebbled leather stitching',
              materialAndShape: 'Classic slim bifold leather wallet',
              distinctiveFeatures: ['pebbled grain', 'dark brown tone'],
              summary: 'Dark espresso full-grain leather bifold wallet.',
              analysisMode: 'heuristic_fallback',
            },
            lastSeenAt: dec7Day,
            locationId: locByName.get('Student Union Commons')?.id,
            locationText: 'Student Union Commons',
            contactPreference: 'in_app',
            status: 'Recovered',
          },
        ])
        .returning();

      // 5. Seed Found Items
      const insertedFound = await db
        .insert(foundItems)
        .values([
          {
            userId: julian.id,
            itemName: 'Black laptop bag',
            category: 'Bags',
            visibleCharacteristics: 'Matte black nylon bag with diagonal front pocket, navy tag, and dark bottle.',
            description:
              'Found a black backpack / laptop bag left beside the stone benches right outside the library plaza.',
            privateCustodyNotes: 'Top pocket has a silver USB drive and blue pocket notebook. Turned in to Library Front Desk.',
            custodyStatus: 'Library Front Desk',
            imageUrl: '/src/assets/images/item_black_backpack_1796891854132.jpg',
            imageAnalysis: {
              detectedCategory: 'Bags',
              primaryColors: ['black', 'navy'],
              brandOrMarkings: 'Navy side tab and gunmetal hardware',
              materialAndShape: 'Matte black nylon commuter backpack',
              distinctiveFeatures: ['diagonal front zip', 'bottle in side mesh'],
              summary: 'Black commuter bag with diagonal zip and navy tag.',
              analysisMode: 'heuristic_fallback',
            },
            foundAt: dec9Afternoon,
            locationId: locByName.get('Near Main Library Plaza')?.id,
            locationText: 'Near Main Library Plaza',
            status: 'Verification Pending',
          },
          {
            userId: maya.id,
            itemName: 'Silver ultrabook with gray felt sleeve',
            category: 'Laptops',
            visibleCharacteristics: '14-inch silver laptop with dark felt sleeve found in ENG-104.',
            description:
              'Left plugged in near the second-floor Engineering Hall study booth. Handed to Campus Security Desk.',
            privateCustodyNotes: 'Departmental sticker on bottom plate ending in 4409.',
            custodyStatus: 'Campus Security Desk',
            imageUrl: '/src/assets/images/item_silver_laptop_1796891853858.jpg',
            imageAnalysis: {
              detectedCategory: 'Laptops',
              primaryColors: ['silver', 'charcoal'],
              brandOrMarkings: 'Silver unibody with felt sleeve',
              materialAndShape: '14-inch silver aluminum laptop',
              distinctiveFeatures: ['charcoal felt sleeve'],
              summary: 'Silver laptop with charcoal felt sleeve.',
              analysisMode: 'heuristic_fallback',
            },
            foundAt: dec8Evening,
            locationId: locByName.get('Engineering Hall North')?.id,
            locationText: 'Engineering Hall North',
            status: 'Matching',
          },
          {
            userId: admin.id,
            itemName: 'Dark brown leather wallet',
            category: 'Wallets',
            visibleCharacteristics: 'Pebbled espresso leather bifold wallet found under cafe table.',
            description: 'Turned in by dining staff at Student Union Commons.',
            privateCustodyNotes: 'Transit card ending 8821 verified against owner ID.',
            custodyStatus: 'Campus Security Desk',
            imageUrl: '/src/assets/images/item_leather_wallet_1796891854852.jpg',
            foundAt: dec7Later,
            locationId: locByName.get('Student Union Commons')?.id,
            locationText: 'Student Union Commons',
            status: 'Recovered',
          },
          {
            userId: julian.id,
            itemName: 'Slate-blue wireless earbuds case',
            category: 'Electronics',
            visibleCharacteristics: 'Matte slate-blue silicone case with black aluminum carabiner clip.',
            description: 'Found near the Campus Recreation Center locker corridor benches.',
            privateCustodyNotes: 'Right earbud has a faint scratch near the sensor.',
            custodyStatus: 'Campus Security Desk',
            imageUrl: '/src/assets/images/item_wireless_earbuds_1796891855356.jpg',
            foundAt: new Date('2026-12-09T16:00:00Z'),
            locationId: locByName.get('Campus Recreation Center')?.id,
            locationText: 'Campus Recreation Center',
            status: 'Found',
          },
          {
            userId: maya.id,
            itemName: 'Brass & silver keys on navy lanyard',
            category: 'Keys',
            visibleCharacteristics: 'Two brass keys, one silver key, two matte black tracker fobs on navy lanyard.',
            description: 'Found on a table at North Quad Café during afternoon rush.',
            privateCustodyNotes: 'One brass key stamped YALE; black tracker has small white dot on back.',
            custodyStatus: 'Student Union Desk',
            imageUrl: '/src/assets/images/item_brass_keys_1796891856053.jpg',
            foundAt: new Date('2026-12-09T18:10:00Z'),
            locationId: locByName.get('North Quad Café')?.id,
            locationText: 'North Quad Café',
            status: 'Found',
          },
        ])
        .returning();

      // 6. Seed AI Matches
      const insertedMatches = await db
        .insert(aiMatches)
        .values([
          {
            lostItemId: insertedLost[0].id,
            foundItemId: insertedFound[0].id,
            confidenceScore: 94,
            imageSimilarity: 95,
            categorySimilarity: 98,
            descriptionSimilarity: 92,
            locationSimilarity: 94,
            timeSimilarity: 93,
            visualFeaturesMatch:
              'Matched matte black nylon weave, diagonal front zipper, navy side tag, and bottle pocket.',
            explanation:
              'High-confidence match (94%): Black commuter backpack lost at Central Science Library aligns closely with Black laptop bag found at Near Main Library Plaza within 2.5 hours.',
            analysisMode: 'heuristic_fallback',
            status: 'Verification Sent',
          },
          {
            lostItemId: insertedLost[1].id,
            foundItemId: insertedFound[1].id,
            confidenceScore: 91,
            imageSimilarity: 93,
            categorySimilarity: 98,
            descriptionSimilarity: 88,
            locationSimilarity: 98,
            timeSimilarity: 92,
            visualFeaturesMatch:
              'Matched 14-inch silver unibody chassis alongside dark charcoal felt sleeve.',
            explanation:
              'High-confidence match (91%): Same building (Engineering Hall North) within 2 hours with matching laptop & sleeve profile.',
            analysisMode: 'heuristic_fallback',
            status: 'Pending',
          },
          {
            lostItemId: insertedLost[2].id,
            foundItemId: insertedFound[2].id,
            confidenceScore: 96,
            imageSimilarity: 96,
            categorySimilarity: 98,
            descriptionSimilarity: 94,
            locationSimilarity: 98,
            timeSimilarity: 95,
            visualFeaturesMatch: 'Matched dark espresso pebbled full-grain bifold leather texture.',
            explanation:
              'Verified and recovered match (96%): Owner answered private verification clues accurately.',
            analysisMode: 'heuristic_fallback',
            status: 'Recovered',
          },
        ])
        .returning();

      // 7. Seed Multi-Agent Activity Timeline
      await db.insert(agentActivities).values([
        {
          matchId: insertedMatches[0].id,
          lostItemId: insertedLost[0].id,
          foundItemId: insertedFound[0].id,
          agentName: 'Image Detective',
          taskTitle: 'Visual feature extraction on Black backpack',
          findings: 'Detected matte black ballistic nylon, diagonal front zip, and navy side label (95%).',
          scoreContribution: 95,
          analysisMode: 'heuristic_fallback',
          status: 'completed',
        },
        {
          matchId: insertedMatches[0].id,
          lostItemId: insertedLost[0].id,
          foundItemId: insertedFound[0].id,
          agentName: 'Description Detective',
          taskTitle: 'Semantic synonym analysis: backpack ↔ laptop bag',
          findings: 'Resolved synonymous phrasing ("commuter backpack" / "laptop bag") and zipper details (92%).',
          scoreContribution: 92,
          analysisMode: 'heuristic_fallback',
          status: 'completed',
        },
        {
          matchId: insertedMatches[0].id,
          lostItemId: insertedLost[0].id,
          foundItemId: insertedFound[0].id,
          agentName: 'Location Detective',
          taskTitle: 'Campus proximity check: Library ↔ Library Plaza',
          findings: 'Calculated 42m spatial separation inside Central Campus Library zone (94%).',
          scoreContribution: 94,
          analysisMode: 'heuristic_fallback',
          status: 'completed',
        },
        {
          matchId: insertedMatches[0].id,
          lostItemId: insertedLost[0].id,
          foundItemId: insertedFound[0].id,
          agentName: 'Time Detective',
          taskTitle: 'Temporal correlation on Dec 9 reports',
          findings: 'Found report logged 2h 25m after last-seen timestamp (93%).',
          scoreContribution: 93,
          analysisMode: 'heuristic_fallback',
          status: 'completed',
        },
        {
          matchId: insertedMatches[0].id,
          lostItemId: insertedLost[0].id,
          foundItemId: insertedFound[0].id,
          agentName: 'Match Coordinator',
          taskTitle: 'Synthesized Match #1 at 94% confidence',
          findings: 'Combined all 4 detective scores and triggered Verification Agent.',
          scoreContribution: 94,
          analysisMode: 'heuristic_fallback',
          status: 'completed',
        },
        {
          matchId: insertedMatches[0].id,
          lostItemId: insertedLost[0].id,
          foundItemId: insertedFound[0].id,
          agentName: 'Verification Agent',
          taskTitle: 'Generated 3 private ownership challenge questions',
          findings: 'Created blind verification questions from private pocket & notebook clues without leaking details.',
          scoreContribution: 100,
          analysisMode: 'heuristic_fallback',
          status: 'completed',
        },
      ]);

      // 8. Seed Verification Questions for Match #1 and Match #2
      await db.insert(verificationQuestions).values([
        {
          matchId: insertedMatches[0].id,
          questionText: 'What specific digital storage device and notebook are inside the small top zippered pocket?',
          expectedClueSummary: 'Silver SanDisk 128GB flash drive and blue Moleskine notebook with CS-188 notes',
          questionOrder: 1,
        },
        {
          matchId: insertedMatches[0].id,
          questionText: 'What course code or subject appears on the first page of the notebook inside the bag?',
          expectedClueSummary: 'CS-188 notes on page 1',
          questionOrder: 2,
        },
        {
          matchId: insertedMatches[1].id,
          questionText: 'What asset tag number is printed on the underside of the laptop chassis?',
          expectedClueSummary: 'EE-4409',
          questionOrder: 1,
        },
        {
          matchId: insertedMatches[1].id,
          questionText: 'Describe the custom lockscreen or desktop wallpaper image on the laptop.',
          expectedClueSummary: 'Circuit schematic',
          questionOrder: 2,
        },
      ]);

      // 9. Seed Recovery Requests
      await db.insert(recoveryRequests).values([
        {
          matchId: insertedMatches[2].id,
          claimantUserId: maya.id,
          finderUserId: admin.id,
          status: 'Recovered',
          aiVerificationSummary: 'Owner accurately identified transit pass ending in 8821 and café receipt.',
          aiVerificationScore: 96,
          pickupLocation: 'Campus Security & Property Desk (SEC-01)',
          pickupInstructions: 'Verified student ID presented at Window 2.',
          claimantConfirmed: true,
          finderConfirmed: true,
          reviewedByAdminId: admin.id,
          adminNotes: 'Verified and closed smoothly.',
        },
      ]);

      // 10. Seed Notifications
      await db.insert(notifications).values([
        {
          userId: maya.id,
          type: 'match_found',
          title: '94% AI Match Found for Black commuter backpack',
          message: 'A matching Black laptop bag was found Near Main Library Plaza. Complete ownership verification to claim.',
          relatedMatchId: insertedMatches[0].id,
          isRead: false,
        },
        {
          userId: julian.id,
          type: 'match_found',
          title: '91% AI Match Found for Silver 14-inch aluminum ultrabook',
          message: 'Matching found report logged in Engineering Hall North. Ready for ownership verification.',
          relatedMatchId: insertedMatches[1].id,
          isRead: false,
        },
      ]);

      // 11. Audit Log
      await db.insert(auditLogs).values([
        {
          actorUserId: admin.id,
          action: 'PLATFORM_INITIALIZED',
          entityType: 'system',
          details: 'Initial campus locations, categories, and demonstration cases seeded.',
        },
      ]);

      seeded = true;
    } catch (error) {
      console.error('Database seed check failed:', error);
    } finally {
      seedPromise = null;
    }
  })();

  return seedPromise;
}
