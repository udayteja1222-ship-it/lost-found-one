export type UserRole = 'student' | 'faculty' | 'admin';

export interface UserProfile {
  id: number;
  uid: string;
  email: string;
  fullName: string;
  role: UserRole;
  campusId: string | null;
  department: string | null;
  phone: string | null;
  emailVerified: boolean;
  avatarUrl: string | null;
  createdAt?: string;
}

export interface CampusLocation {
  id: number;
  name: string;
  buildingCode: string;
  zone: string;
  latitude: number;
  longitude: number;
  description: string | null;
}

export interface ItemCategory {
  id: number;
  name: string;
  description: string | null;
  isActive: boolean;
}

export interface ImageAnalysisMetadata {
  detectedCategory?: string;
  primaryColors?: string[];
  brandOrMarkings?: string;
  materialAndShape?: string;
  distinctiveFeatures?: string[];
  summary?: string;
  analysisMode?: 'gemini_ai' | 'heuristic_fallback';
}

export interface LostItem {
  id: number;
  userId: number;
  itemName: string;
  category: string;
  description: string;
  privateDetails?: string;
  imageUrl: string | null;
  imageAnalysis: ImageAnalysisMetadata | null;
  lastSeenAt: string;
  locationId: number | null;
  locationText: string;
  contactPreference: string;
  status: string;
  isFlagged: boolean;
  flagReason?: string | null;
  createdAt: string;
}

export interface FoundItem {
  id: number;
  userId: number;
  itemName: string;
  category: string;
  visibleCharacteristics: string;
  description: string;
  privateCustodyNotes?: string | null;
  custodyStatus: string;
  imageUrl: string | null;
  imageAnalysis: ImageAnalysisMetadata | null;
  foundAt: string;
  locationId: number | null;
  locationText: string;
  status: string;
  isFlagged: boolean;
  flagReason?: string | null;
  createdAt: string;
}

export interface VerificationQuestion {
  id: number;
  questionText: string;
  questionOrder: number;
  expectedClueSummary?: string;
}

export interface VerificationAnswer {
  id: number;
  matchId: number;
  questionId: number;
  claimantUserId: number;
  answerText: string;
  aiEvaluationScore: number | null;
  aiEvaluationNotes: string | null;
  createdAt: string;
}

export interface RecoveryRequest {
  id: number;
  matchId: number;
  claimantUserId: number;
  finderUserId: number;
  status: string;
  aiVerificationSummary: string | null;
  aiVerificationScore: number | null;
  pickupLocation: string | null;
  pickupInstructions: string | null;
  claimantConfirmed: boolean;
  finderConfirmed: boolean;
  adminNotes: string | null;
  createdAt: string;
  questions?: VerificationQuestion[];
  answers?: VerificationAnswer[];
}

export interface AIMatch {
  id: number;
  lostItemId: number;
  foundItemId: number;
  confidenceScore: number;
  imageSimilarity: number;
  categorySimilarity: number;
  descriptionSimilarity: number;
  locationSimilarity: number;
  timeSimilarity: number;
  visualFeaturesMatch: string;
  explanation: string;
  analysisMode: 'gemini_ai' | 'heuristic_fallback';
  status: string;
  createdAt: string;
  lostItem: LostItem | null;
  foundItem: FoundItem | null;
  questions: VerificationQuestion[];
  answers: VerificationAnswer[];
  recoveryRequest: RecoveryRequest | null;
}

export interface AgentActivity {
  id: number;
  matchId: number | null;
  lostItemId: number | null;
  foundItemId: number | null;
  agentName: string;
  taskTitle: string;
  findings: string;
  scoreContribution: number | null;
  analysisMode: 'gemini_ai' | 'heuristic_fallback';
  status: string;
  createdAt: string;
}

export interface NotificationItem {
  id: number;
  userId: number;
  type: string;
  title: string;
  message: string;
  relatedMatchId: number | null;
  isRead: boolean;
  createdAt: string;
}

export interface PlatformStatsResponse {
  stats: {
    totalItemsReported: number;
    successfulRecoveries: number;
    activeAiMatches: number;
    pendingReports: number;
  };
  aiProviderConfigured: boolean;
  aiMode: 'gemini_ai' | 'heuristic_fallback';
  categories: ItemCategory[];
  locations: CampusLocation[];
  categoryBreakdown: Array<{ category: string; lost: number; found: number }>;
  showcaseLost: LostItem[];
  showcaseFound: FoundItem[];
}

export interface ControlCenterResponse {
  aiProviderConfigured: boolean;
  agents: Array<{
    name: string;
    processedCount: number;
    latestTask: string;
    latestFindings: string;
    analysisMode: 'gemini_ai' | 'heuristic_fallback';
    lastActiveAt: string | null;
  }>;
  activities: AgentActivity[];
  recentMatches: AIMatch[];
}
