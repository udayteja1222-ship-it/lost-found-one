import { relations } from 'drizzle-orm';
import {
  boolean,
  doublePrecision,
  index,
  integer,
  jsonb,
  pgTable,
  serial,
  text,
  timestamp,
} from 'drizzle-orm/pg-core';

export const users = pgTable('users', {
  id: serial('id').primaryKey(),
  uid: text('uid').notNull().unique(),
  email: text('email').notNull().unique(),
  fullName: text('full_name').notNull(),
  role: text('role').notNull().default('student'),
  campusId: text('campus_id'),
  department: text('department'),
  phone: text('phone'),
  passwordHash: text('password_hash'),
  emailVerified: boolean('email_verified').notNull().default(false),
  verificationToken: text('verification_token'),
  resetToken: text('reset_token'),
  resetTokenExpiresAt: timestamp('reset_token_expires_at'),
  avatarUrl: text('avatar_url'),
  createdAt: timestamp('created_at').defaultNow().notNull(),
  updatedAt: timestamp('updated_at').defaultNow().notNull(),
});

export const campusLocations = pgTable('campus_locations', {
  id: serial('id').primaryKey(),
  name: text('name').notNull().unique(),
  buildingCode: text('building_code').notNull(),
  zone: text('zone').notNull(),
  latitude: doublePrecision('latitude').notNull(),
  longitude: doublePrecision('longitude').notNull(),
  description: text('description'),
  createdAt: timestamp('created_at').defaultNow().notNull(),
});

export const itemCategories = pgTable('item_categories', {
  id: serial('id').primaryKey(),
  name: text('name').notNull().unique(),
  description: text('description'),
  isActive: boolean('is_active').notNull().default(true),
  createdAt: timestamp('created_at').defaultNow().notNull(),
});

export interface ImageAnalysisMetadata {
  detectedCategory?: string;
  primaryColors?: string[];
  brandOrMarkings?: string;
  materialAndShape?: string;
  distinctiveFeatures?: string[];
  summary?: string;
  analysisMode?: 'gemini_ai' | 'heuristic_fallback';
}

export const lostItems = pgTable('lost_items', {
  id: serial('id').primaryKey(),
  userId: integer('user_id')
    .references(() => users.id, { onDelete: 'cascade' })
    .notNull(),
  itemName: text('item_name').notNull(),
  category: text('category').notNull(),
  description: text('description').notNull(),
  privateDetails: text('private_details').notNull(),
  imageUrl: text('image_url'),
  imageAnalysis: jsonb('image_analysis').$type<ImageAnalysisMetadata>(),
  lastSeenAt: timestamp('last_seen_at').notNull(),
  locationId: integer('location_id').references(() => campusLocations.id),
  locationText: text('location_text').notNull(),
  contactPreference: text('contact_preference').notNull().default('in_app'),
  status: text('status').notNull().default('Lost'),
  isFlagged: boolean('is_flagged').notNull().default(false),
  flagReason: text('flag_reason'),
  createdAt: timestamp('created_at').defaultNow().notNull(),
  updatedAt: timestamp('updated_at').defaultNow().notNull(),
}, (t) => [
  index('lost_items_user_status_idx').on(t.userId, t.status),
  index('lost_items_category_status_idx').on(t.category, t.status),
]);

export const foundItems = pgTable('found_items', {
  id: serial('id').primaryKey(),
  userId: integer('user_id')
    .references(() => users.id, { onDelete: 'cascade' })
    .notNull(),
  itemName: text('item_name').notNull(),
  category: text('category').notNull(),
  visibleCharacteristics: text('visible_characteristics').notNull(),
  description: text('description').notNull(),
  privateCustodyNotes: text('private_custody_notes'),
  custodyStatus: text('custody_status').notNull().default('Campus Security Desk'),
  imageUrl: text('image_url'),
  imageAnalysis: jsonb('image_analysis').$type<ImageAnalysisMetadata>(),
  foundAt: timestamp('found_at').notNull(),
  locationId: integer('location_id').references(() => campusLocations.id),
  locationText: text('location_text').notNull(),
  status: text('status').notNull().default('Found'),
  isFlagged: boolean('is_flagged').notNull().default(false),
  flagReason: text('flag_reason'),
  createdAt: timestamp('created_at').defaultNow().notNull(),
  updatedAt: timestamp('updated_at').defaultNow().notNull(),
}, (t) => [
  index('found_items_user_status_idx').on(t.userId, t.status),
  index('found_items_category_status_idx').on(t.category, t.status),
]);

export const aiMatches = pgTable('ai_matches', {
  id: serial('id').primaryKey(),
  lostItemId: integer('lost_item_id')
    .references(() => lostItems.id, { onDelete: 'cascade' })
    .notNull(),
  foundItemId: integer('found_item_id')
    .references(() => foundItems.id, { onDelete: 'cascade' })
    .notNull(),
  confidenceScore: integer('confidence_score').notNull(),
  imageSimilarity: integer('image_similarity').notNull(),
  categorySimilarity: integer('category_similarity').notNull(),
  descriptionSimilarity: integer('description_similarity').notNull(),
  locationSimilarity: integer('location_similarity').notNull(),
  timeSimilarity: integer('time_similarity').notNull(),
  visualFeaturesMatch: text('visual_features_match').notNull(),
  explanation: text('explanation').notNull(),
  analysisMode: text('analysis_mode').notNull().default('heuristic_fallback'),
  status: text('status').notNull().default('Pending'),
  createdAt: timestamp('created_at').defaultNow().notNull(),
  updatedAt: timestamp('updated_at').defaultNow().notNull(),
}, (t) => [
  index('ai_matches_lost_found_idx').on(t.lostItemId, t.foundItemId),
  index('ai_matches_confidence_idx').on(t.confidenceScore),
]);

export const agentActivities = pgTable('agent_activities', {
  id: serial('id').primaryKey(),
  matchId: integer('match_id').references(() => aiMatches.id, { onDelete: 'cascade' }),
  lostItemId: integer('lost_item_id').references(() => lostItems.id, { onDelete: 'cascade' }),
  foundItemId: integer('found_item_id').references(() => foundItems.id, { onDelete: 'cascade' }),
  agentName: text('agent_name').notNull(),
  taskTitle: text('task_title').notNull(),
  findings: text('findings').notNull(),
  scoreContribution: integer('score_contribution'),
  analysisMode: text('analysis_mode').notNull().default('heuristic_fallback'),
  status: text('status').notNull().default('completed'),
  createdAt: timestamp('created_at').defaultNow().notNull(),
}, (t) => [
  index('agent_activities_created_idx').on(t.createdAt),
  index('agent_activities_match_idx').on(t.matchId),
]);

export const verificationQuestions = pgTable('verification_questions', {
  id: serial('id').primaryKey(),
  matchId: integer('match_id')
    .references(() => aiMatches.id, { onDelete: 'cascade' })
    .notNull(),
  questionText: text('question_text').notNull(),
  expectedClueSummary: text('expected_clue_summary').notNull(),
  questionOrder: integer('question_order').notNull().default(1),
  createdAt: timestamp('created_at').defaultNow().notNull(),
});

export const verificationAnswers = pgTable('verification_answers', {
  id: serial('id').primaryKey(),
  matchId: integer('match_id')
    .references(() => aiMatches.id, { onDelete: 'cascade' })
    .notNull(),
  questionId: integer('question_id')
    .references(() => verificationQuestions.id, { onDelete: 'cascade' })
    .notNull(),
  claimantUserId: integer('claimant_user_id')
    .references(() => users.id, { onDelete: 'cascade' })
    .notNull(),
  answerText: text('answer_text').notNull(),
  aiEvaluationScore: integer('ai_evaluation_score'),
  aiEvaluationNotes: text('ai_evaluation_notes'),
  createdAt: timestamp('created_at').defaultNow().notNull(),
});

export const notifications = pgTable('notifications', {
  id: serial('id').primaryKey(),
  userId: integer('user_id')
    .references(() => users.id, { onDelete: 'cascade' })
    .notNull(),
  type: text('type').notNull(),
  title: text('title').notNull(),
  message: text('message').notNull(),
  relatedMatchId: integer('related_match_id').references(() => aiMatches.id, {
    onDelete: 'set null',
  }),
  isRead: boolean('is_read').notNull().default(false),
  createdAt: timestamp('created_at').defaultNow().notNull(),
}, (t) => [
  index('notifications_user_read_idx').on(t.userId, t.isRead),
]);

export const recoveryRequests = pgTable('recovery_requests', {
  id: serial('id').primaryKey(),
  matchId: integer('match_id')
    .references(() => aiMatches.id, { onDelete: 'cascade' })
    .notNull(),
  claimantUserId: integer('claimant_user_id')
    .references(() => users.id, { onDelete: 'cascade' })
    .notNull(),
  finderUserId: integer('finder_user_id')
    .references(() => users.id, { onDelete: 'cascade' })
    .notNull(),
  status: text('status').notNull().default('Verification Pending'),
  aiVerificationSummary: text('ai_verification_summary'),
  aiVerificationScore: integer('ai_verification_score'),
  pickupLocation: text('pickup_location'),
  pickupInstructions: text('pickup_instructions'),
  claimantConfirmed: boolean('claimant_confirmed').notNull().default(false),
  finderConfirmed: boolean('finder_confirmed').notNull().default(false),
  reviewedByAdminId: integer('reviewed_by_admin_id').references(() => users.id),
  adminNotes: text('admin_notes'),
  createdAt: timestamp('created_at').defaultNow().notNull(),
  updatedAt: timestamp('updated_at').defaultNow().notNull(),
}, (t) => [
  index('recovery_requests_match_idx').on(t.matchId),
  index('recovery_requests_status_idx').on(t.status),
]);

export const auditLogs = pgTable('audit_logs', {
  id: serial('id').primaryKey(),
  actorUserId: integer('actor_user_id').references(() => users.id, { onDelete: 'set null' }),
  action: text('action').notNull(),
  entityType: text('entity_type').notNull(),
  entityId: integer('entity_id'),
  details: text('details').notNull(),
  createdAt: timestamp('created_at').defaultNow().notNull(),
});

export const usersRelations = relations(users, ({ many }) => ({
  lostItems: many(lostItems),
  foundItems: many(foundItems),
  notifications: many(notifications),
}));

export const lostItemsRelations = relations(lostItems, ({ one, many }) => ({
  owner: one(users, { fields: [lostItems.userId], references: [users.id] }),
  location: one(campusLocations, {
    fields: [lostItems.locationId],
    references: [campusLocations.id],
  }),
  matches: many(aiMatches),
}));

export const foundItemsRelations = relations(foundItems, ({ one, many }) => ({
  finder: one(users, { fields: [foundItems.userId], references: [users.id] }),
  location: one(campusLocations, {
    fields: [foundItems.locationId],
    references: [campusLocations.id],
  }),
  matches: many(aiMatches),
}));

export const aiMatchesRelations = relations(aiMatches, ({ one, many }) => ({
  lostItem: one(lostItems, { fields: [aiMatches.lostItemId], references: [lostItems.id] }),
  foundItem: one(foundItems, { fields: [aiMatches.foundItemId], references: [foundItems.id] }),
  questions: many(verificationQuestions),
  answers: many(verificationAnswers),
  recoveryRequests: many(recoveryRequests),
}));
