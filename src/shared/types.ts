export type RoleType =
  | 'forensic'
  | 'murderer'
  | 'accomplice'
  | 'witness'
  | 'investigator';

export type GamePhase =
  | 'LOBBY'
  | 'NIGHT'
  | 'FORENSIC_SETUP'
  | 'PRE_ANALYSIS_REVIEW'
  | 'INVESTIGATION'
  | 'FORENSIC_REPLACE'
  | 'WITNESS_HUNT'
  | 'WITNESS_SHOT_ANIM'
  | 'GAME_OVER';

export interface PendingSolve {
  id: string;
  round: number;
  guesserToken: string;
  guesserName: string;
  suspectToken: string;
  suspectName: string;
  meansCard: MeansCard;
  evidenceCard: EvidenceCard;
  isActuallyCorrect?: boolean; // Sent ONLY to Forensic Scientist
}

export interface VerdictAnnouncement {
  id: string;
  verdict: 'yes' | 'no';
  guesserName: string;
  suspectName: string;
  meansName: string;
  evidenceName: string;
  createdAt: number;
}

export interface WitnessShotResult {
  murdererName: string;
  targetToken: string;
  targetName: string;
  realWitnessName: string;
  success: boolean;
  timedOut?: boolean;
  firedAt: number;
}

export interface PostGameReaction {
  token: string;
  nickname: string;
  role: RoleType;
  personalityLabel?: string;
  text: string;
}

export type ForensicMode = 'random' | 'human_only' | 'ai_only';

export type MeansCategory =
  | 'blade'
  | 'poison'
  | 'rope'
  | 'blunt'
  | 'electric'
  | 'fire'
  | 'gun'
  | 'medical'
  | 'heavy'
  | 'trap';

export type EvidenceCategory =
  | 'bio'
  | 'document'
  | 'accessory'
  | 'fabric'
  | 'food'
  | 'tech'
  | 'tool'
  | 'nature'
  | 'currency'
  | 'trace';

export interface MeansCard {
  id: string;
  name: string;
  category: MeansCategory;
}

export interface EvidenceCard {
  id: string;
  name: string;
  category: EvidenceCategory;
}

export type TileKind = 'cause' | 'location' | 'scene';

export interface SceneTile {
  id: string;
  title: string;
  kind: TileKind;
  options: [string, string, string, string, string, string];
}

export interface ActiveSceneTile extends SceneTile {
  bulletIndex: number | null; // 0..5
  extraBulletIndex?: number | null; // Used by Event Tile "พยานปิดปากเงียบ"
  isHiddenTemporarily?: boolean; // Used by Event Tile "ไฟดับทั้งตึก"
  replacedInRound?: number;
}

export interface EventTile {
  id: string;
  title: string;
  subtitle: string;
  effectDescription: string;
  effectCode:
    | 'EXTRA_BULLET'
    | 'MOVE_BULLET'
    | 'URGENT_TIMER'
    | 'EXTRA_SCENE_TILE'
    | 'BLACKOUT_BRIEF'
    | 'PARTIAL_FEEDBACK';
}

export type PersonalityId =
  | 'male_hothead'
  | 'female_fierce'
  | 'male_gentleman'
  | 'female_polite'
  | 'male_nerd'
  | 'male_senior'
  | 'female_senior'
  | 'female_junior';

export interface AiPersonality {
  id: PersonalityId;
  gender: 'male' | 'female';
  age: number;
  label: string;
  groupLabel: string;
  shortTrait: string;
  pronounRules: string;
  toneInstruction: string;
}

export type AnalysisTimeOption = 30 | 45 | 60 | 90 | 120;

export type TurnStage =
  | 'SPEAKING'
  | 'DECISION_PROMPT'
  | 'SOLVE_PICKING'
  | 'WAITING_VERDICT'
  | null;

export interface RoomSettings {
  forensicMode: ForensicMode;
  selectedForensicToken: string; // 'RANDOM' or specific player token
  useEventTiles: boolean;
  doubleAccompliceAtTen: boolean;
  analysisTimeSec: AnalysisTimeOption;
}

export interface ChatMessage {
  id: string;
  senderToken: string | null; // null for system messages
  senderName: string;
  text: string;
  timestamp: number;
  kind: 'chat' | 'system' | 'solve' | 'event' | 'ai_error';
  isBot?: boolean;
  isAiTakeover?: boolean;
}

export interface SolveAttempt {
  id: string;
  round: number;
  guesserToken: string;
  guesserName: string;
  suspectToken: string;
  suspectName: string;
  meansCard: MeansCard;
  evidenceCard: EvidenceCard;
  correct: boolean;
  partialHint?: string;
  timestamp: number;
}

export interface PublicPlayerView {
  token: string;
  nickname: string;
  isHost: boolean;
  isBot: boolean;
  isBotControlled: boolean;
  connected: boolean;
  hasBadge: boolean;
  isReady: boolean;
  seatIndex: number;
  personalityLabel?: string;
  personalityAge?: number;
  personalityGender?: 'male' | 'female';
  meansCards: MeansCard[];
  evidenceCards: EvidenceCard[];
  revealedRole?: RoleType; // Visible if Forensic, self, privileged role, or Game Over
  isForensic: boolean;
}

export interface SecretKnowledge {
  myRole: RoleType | null;
  murdererToken?: string;
  murdererName?: string;
  accompliceTokens?: string[];
  accompliceNames?: string[];
  witnessSuspectTokens?: string[]; // Shuffled Murderer + Accomplice(s) for Witness only
  witnessSuspectNames?: string[];
  solution?: {
    murdererToken: string;
    meansId: string;
    evidenceId: string;
  };
}

export interface GameOverSummary {
  winner: 'investigators' | 'murderer';
  reason: string;
  murdererToken: string;
  murdererName: string;
  accompliceNames: string[];
  solutionMeans: MeansCard;
  solutionEvidence: EvidenceCard;
  witnessToken?: string;
  witnessName?: string;
  witnessHuntTargetName?: string;
  witnessHuntSuccess?: boolean;
  roleReveal: Array<{
    token: string;
    nickname: string;
    role: RoleType;
    isBot: boolean;
    personalityLabel?: string;
  }>;
  postGameReactions: PostGameReaction[];
  postGameReactionsStatus?: 'loading' | 'ready' | 'error';
}

export interface ClientGameState {
  roomId: string;
  phase: GamePhase;
  round: number; // 1..3
  maxRounds: number;
  settings: RoomSettings;
  selfToken: string;
  players: PublicPlayerView[];
  secret: SecretKnowledge;
  activeTiles: ActiveSceneTile[];
  activeEvent: EventTile | null;
  pendingReplacementTile: SceneTile | null; // Visible only to Forensic during FORENSIC_REPLACE
  pendingSolve: PendingSolve | null; // Forensic Judge pending accusation
  activeVerdict: VerdictAnnouncement | null; // Full-screen "ใช่!" / "ไม่ใช่!" broadcast
  witnessShot: WitnessShotResult | null; // 4-second full-screen Sniper Shot animation
  timerEndsAt: number | null; // Epoch ms
  timerDurationSec: number;
  currentSpeakerToken: string | null;
  currentSpeakerName: string | null;
  speakerPosition: number; // 1-indexed queue position
  speakerTotal: number;
  turnStage: TurnStage;
  spotlightNonce: number;
  reviewReadyCount: number;
  reviewTotalCount: number;
  readyCount: number;
  humanActiveCount: number;
  solveAttempts: SolveAttempt[];
  chat: ChatMessage[];
  nightSecretChat: ChatMessage[];
  typingBotName: string | null;
  gameOver: GameOverSummary | null;
  aiStatus: {
    geminiConfigured: boolean;
    groqConfigured: boolean;
  };
}
