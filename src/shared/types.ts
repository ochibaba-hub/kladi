export const KLADI_COLORS = {
  feldgrau: '#3A4B41',
  feldgrauDark: '#2B3830',
  wheat: '#E6CFA7',
  wheatDeep: '#D5BA8A',
  canvas: '#F7F5EF',
  surface: '#FFFFFF',
  surfaceMuted: '#EFECE3',
  ink: '#222B26',
  inkMuted: '#5C655F',
  hairline: '#DDD8CB',
} as const;

export type UserRole = 'customer' | 'seller' | 'admin';
export type LanguageCode = 'en' | 'sw';
export type SellerStatus = 'draft' | 'pending_review' | 'approved' | 'rejected' | 'suspended';
export type VerificationStatus = 'not_started' | 'pending' | 'verified' | 'rejected';
export type ProductStatus = 'draft' | 'pending_review' | 'approved' | 'rejected' | 'archived';
export type OrderStatus =
  | 'pending_payment'
  | 'paid'
  | 'processing'
  | 'shipped'
  | 'delivered'
  | 'completed'
  | 'disputed'
  | 'cancelled'
  | 'refund_requested'
  | 'partially_refunded'
  | 'refunded';
export type PaymentStatus =
  | 'pending'
  | 'processing'
  | 'paid'
  | 'secured'
  | 'completed'
  | 'failed'
  | 'cancelled'
  | 'refund_pending'
  | 'partially_refunded'
  | 'refunded'
  | 'disputed'
  | 'release_pending'
  | 'released';
export type PayoutStatus = 'requested' | 'approved' | 'processing' | 'paid' | 'rejected' | 'failed';
export type FulfilmentStatus =
  | 'pending'
  | 'accepted'
  | 'rejected'
  | 'packed'
  | 'preparing'
  | 'ready_for_collection'
  | 'dispatched'
  | 'in_transit'
  | 'out_for_delivery'
  | 'shipped'
  | 'delivered'
  | 'delivery_failed'
  | 'returned_to_seller'
  | 'cancelled';
export type DeliveryProviderMode = 'seller_manual' | 'kladi_fleet';
export type EscrowHoldingStatus =
  | 'pending'
  | 'secured'
  | 'disputed'
  | 'release_pending'
  | 'released'
  | 'refund_pending'
  | 'refunded';
export type DisputeCategory =
  | 'never_arrived'
  | 'never_dispatched'
  | 'wrong_item'
  | 'damaged_item'
  | 'missing_items'
  | 'significantly_different'
  | 'suspected_fraud'
  | 'other';
export type DisputeStatus = 'open' | 'under_review' | 'resolved' | 'closed';
export type DisputeResolution =
  | 'full_refund'
  | 'partial_refund'
  | 'release_seller_payout'
  | 'return_and_refund'
  | 'further_investigation';
export type LedgerEntryType =
  | 'product_sale'
  | 'kladi_commission'
  | 'delivery_fee'
  | 'processing_fee'
  | 'provider_fee'
  | 'seller_payable'
  | 'payout'
  | 'refund'
  | 'commission_refund'
  | 'adjustment';

// -----------------------------------------------------------------------------
// Exact 3D Avatar Schema (Matches firebase-blueprint.json & firestore.rules)
// -----------------------------------------------------------------------------
export interface FaceDNA {
  headWidth: number;
  headHeight: number;
  faceLength: number;
  foreheadSize: number;
  foreheadWidth: number;
  jawWidth: number;
  jawDefinition: number;
  chinWidth: number;
  chinLength: number;
  cheekboneHeight: number;
  cheekFullness: number;
  earShape?: number;
  faceShape?: FaceShape;
}

export interface EyesDNA {
  size: number;
  spacing: number;
  shape: number;
  depth: number;
  angle: number;
  colorHex: string;
  lashIntensity: number;
}

export interface BrowsDNA {
  thickness: number;
  position: number;
  shape: number;
  colorHex: string;
}

export interface NoseDNA {
  width: number;
  length: number;
  bridge: number;
  tip: number;
  nostrilWidth: number;
}

export interface MouthDNA {
  lipFullness: number;
  upperLipShape: number;
  lowerLipShape: number;
  width: number;
  position: number;
  colorHex: string;
}

export type Undertone = 'warm' | 'neutral' | 'cool' | 'olive';
export type FacialMark = 'none' | 'beauty_mark_left' | 'beauty_mark_right' | 'chin_mole' | 'brow_scar';

export interface SkinDNA {
  colorHex: string;
  undertone: Undertone;
  texture: number;
  freckles: number;
  facialMark: FacialMark;
  blush: number;
  ageLines: number;
  eyeshadowColor: string;
  eyeshadowIntensity: number;
  eyeliner: number;
  lipstickIntensity: number;
  complexion?: SkinComplexion;
}

export type FaceShape = 'oval' | 'round' | 'square' | 'heart' | 'diamond' | 'oblong';
export type SkinComplexion = 'matte' | 'natural' | 'dewy';
export type HairParting = 'none' | 'middle' | 'left' | 'right';
export type HairProfileStyle = 'taper' | 'clean' | 'full';

export type HairStyle =
  // Legacy / shared IDs preserved for backward compatibility
  | 'taper_locs'
  | 'afro_short'
  | 'afro_full'
  | 'box_braids'
  | 'buzz_fade'
  | 'curly_shag'
  | 'wavy_bob'
  | 'long_straight'
  | 'long_wavy'
  | 'sleek_bun'
  | 'side_part'
  | 'bald'
  // Men's full Hair Studio styles
  | 'low_fade'
  | 'mid_fade'
  | 'high_fade'
  | 'skin_fade'
  | 'taper_fade'
  | 'crew_cut'
  | 'textured_crop'
  | 'french_crop'
  | 'curly_top'
  | 'twists'
  | 'two_strand_twists'
  | 'starter_locs'
  | 'short_dreadlocks'
  | 'long_dreadlocks'
  | 'cornrows'
  | 'waves_360'
  | 'slick_back'
  | 'middle_part'
  | 'mullet'
  | 'textured_fringe'
  // Women's full Hair Studio styles
  | 'knotless_braids'
  | 'cornrows_women'
  | 'locs_women'
  | 'twist_outs'
  | 'natural_curls'
  | 'bob_sleek'
  | 'pixie_cut'
  | 'layered_hair'
  | 'ponytail_high'
  | 'shoulder_length'
  | 'protective_updo';

export type HairTexture = 'straight' | 'wavy' | 'curly' | 'coily';

export interface HairDNA {
  style: HairStyle;
  length: number;
  volume: number;
  hairline: number;
  texture: HairTexture;
  colorHex: string;
  density?: number;
  curlPattern?: number;
  parting?: HairParting;
  fadeHeight?: number;
  profileStyle?: HairProfileStyle;
  highlightsEnabled?: boolean;
  highlightColorHex?: string;
}

export type AvatarPoseId =
  | 'natural'
  | 'contrapposto'
  | 'hand_pocket'
  | 'both_relaxed'
  | 'arms_crossed'
  | 'runway'
  | 'three_quarter'
  | 'side_profile'
  | 'relaxed_lean'
  | 'seated'
  | 'streetwear'
  | 'catalogue'
  | 'hands_hip'
  | 'confident_fold'
  | 'lookbook';

export type BeardStyle = 'none' | 'stubble' | 'goatee' | 'short_beard' | 'full_beard';
export type MustacheStyle = 'none' | 'classic' | 'thin' | 'handlebar';
export type SideburnsStyle = 'none' | 'short' | 'medium' | 'long';

export interface BeardDNA {
  beardStyle: BeardStyle;
  mustacheStyle: MustacheStyle;
  sideburns: SideburnsStyle;
  colorHex: string;
}

export type BodyPresentation = 'masculine' | 'feminine' | 'androgynous';

export interface BodyDNA {
  presentation: BodyPresentation;
  height: number;
  build: number;
  shoulders: number;
  torsoLength: number;
  chest: number;
  waist: number;
  hips: number;
  armLength: number;
  legLength: number;
  muscle: number;
}

export interface AvatarIdentity {
  face: FaceDNA;
  eyes: EyesDNA;
  brows: BrowsDNA;
  nose: NoseDNA;
  mouth: MouthDNA;
  skin: SkinDNA;
  hair: HairDNA;
  beard: BeardDNA;
  body: BodyDNA;
}

export type BrandBadgeStyle = 'none' | 'kladi' | 'kld' | 'nbi' | 'savannah' | 'atelier' | 'custom';
export type FabricMaterialFinish =
  | 'auto'
  | 'wool'
  | 'leather'
  | 'suede'
  | 'denim'
  | 'nylon'
  | 'linen'
  | 'satin'
  | 'cotton'
  | 'fleece'
  | 'silk'
  | 'polyester';

export type GarmentAssetStatus = 'ready' | 'requires_adjustment' | 'unavailable';

export type GarmentQualityCategory =
  | 'tops'
  | 'shirts'
  | 'hoodies'
  | 'sweaters'
  | 'sweatshirts'
  | 'jackets'
  | 'blazers'
  | 'coats'
  | 'jeans'
  | 'trousers'
  | 'cargo'
  | 'shorts'
  | 'skirts'
  | 'dresses'
  | 'jumpsuits'
  | 'sneakers'
  | 'boots'
  | 'formal_shoes'
  | 'sandals'
  | 'headwear'
  | 'bags'
  | 'belts'
  | 'accessories';

export interface GarmentAssetMetadata {
  url: string;
  format: 'glb' | 'gltf';
  category: GarmentQualityCategory;
  slot: 'headwear' | 'innerTop' | 'midLayer' | 'outerwear' | 'bottom' | 'dress' | 'shoes' | 'accessories';
  status: GarmentAssetStatus;
  fileSizeBytes: number;
  meshCount: number;
  triangleCount: number;
  materialCount: number;
  textureCount: number;
  isRigged: boolean;
  hasPbrMaterials: boolean;
  boneMatchCount?: number;
  validationIssues: string[];
  qualityNotes?: string;
  isTestAsset?: boolean;
  uploadedAt: string;
}

export type MidLayerType = 'none' | 'hoodie' | 'sweater' | 'zip_track' | 'shirt';
export type ClothingSize = 'XS' | 'S' | 'M' | 'L' | 'XL';
export type GarmentFitEase = 'slim' | 'regular' | 'oversized';

export interface OutfitConfig {
  innerTop: 'tee' | 'shirt' | 'sweater' | 'sport_top' | 'none';
  innerTopColor: string;
  midLayer?: MidLayerType;
  midLayerColor?: string;
  midLayerMaterial?: FabricMaterialFinish;
  outerwear: 'none' | 'varsity' | 'hoodie' | 'jacket' | 'puffer' | 'blazer' | 'zip_track';
  outerwearColor: string;
  outerwearSecondaryColor: string;
  bottom: 'cargo' | 'jeans' | 'trousers' | 'joggers' | 'shorts' | 'sport_shorts' | 'skirt';
  bottomColor: string;
  dress: 'none' | 'midi_dress';
  dressColor: string;
  shoes: 'sneakers' | 'boots' | 'loafers' | 'sandals' | 'slides';
  shoeColor: string;
  shoeAccentColor: string;
  glasses: 'none' | 'round' | 'rectangular' | 'sunglasses';
  glassesColor: string;
  watch: 'none' | 'classic' | 'metal';
  watchColor: string;
  necklace: 'none' | 'pendant' | 'chain' | 'pearls';
  earrings: 'none' | 'studs' | 'hoops';
  bracelet: 'none' | 'cuff' | 'beaded';
  headwear: 'none' | 'cap' | 'beanie' | 'bucket_hat' | 'fedora';
  headwearColor: string;
  bag: 'none' | 'crossbody' | 'tote';
  bagColor: string;
  ring?: 'none' | 'band' | 'signet';
  belt?: 'none' | 'leather' | 'braided';
  scarf?: 'none' | 'draped' | 'wrapped';
  accessoryScale?: number;
  accessoryOffsetY?: number;
  tattoo: 'none' | 'forearm_band' | 'sleeve_geo';
  brandBadge?: BrandBadgeStyle;
  brandText?: string;
  outerwearMaterial?: FabricMaterialFinish;
  bottomMaterial?: FabricMaterialFinish;
  clothingSize?: ClothingSize;
  fitEase?: GarmentFitEase;
}

export type FashionMatchConfidence = 'exact' | 'likely' | 'similar';

export interface FashionAnalysisPin {
  id: string;
  label: string;
  category: string;
  brand: string;
  productName: string;
  collectionOrSeason: string;
  matchConfidence: FashionMatchConfidence;
  pinX: number; // 0..100 percentage from left
  pinY: number; // 0..100 percentage from top
  priceText: string;
  currency: string;
  retailerName: string;
  retailerUrl: string;
  material: string;
  designDetails: string;
  historyNote: string;
  stylingTip: string;
}

export interface FashionAnalysisSource {
  title: string;
  url: string;
}

export interface FashionAnalysisResult {
  summary: string;
  whatYoureWearing: string[];
  designBreakdown: string[];
  brandAndProduct: string[];
  fashionHistory: string[];
  stylingAnalysis: string[];
  stylingRecommendations: string[];
  paletteSuggestions: string[];
  silhouetteNotes: string[];
  items: FashionAnalysisPin[];
  sources: FashionAnalysisSource[];
  groundingUsed: boolean;
  providerLabel: string;
  limitationsNote: string;
}

export interface SavedAvatarRecord {
  id: string;
  ownerId: string;
  name: string;
  source: 'default' | 'photo' | 'custom' | 'template' | 'avaturn' | 'external';
  identityNotes: string;
  activeOutfitId?: string | null;
  externalProvider?: 'avaturn' | 'generic_photo_to_3d' | 'local_parametric';
  externalAvatarId?: string | null;
  glbUrl?: string | null;
  identity: AvatarIdentity;
  lastOutfit: OutfitConfig;
  createdAt: string;
  updatedAt: string;
}

export interface SavedOutfitRecord {
  id: string;
  ownerId: string;
  name: string;
  outfit: OutfitConfig;
  createdAt: string;
  updatedAt: string;
}

export interface SavedHairstyleRecord {
  id: string;
  ownerId: string;
  name: string;
  hair: HairDNA;
  isFavorite?: boolean;
  createdAt: string;
  updatedAt: string;
}

export interface AvatarGenerationJobRecord {
  id: string;
  ownerId: string;
  provider: 'avaturn' | 'generic_photo_to_3d' | 'local_parametric';
  status: 'queued' | 'processing' | 'ready' | 'requires_credentials' | 'failed';
  externalAvatarId: string | null;
  glbUrl: string | null;
  bodyType: 'male' | 'female';
  photoCount: number;
  message: string;
  createdAt: string;
  updatedAt: string;
}

export type TryOnCategory = 'auto' | 'tops' | 'bottoms' | 'one-pieces';
export type TryOnMode = 'performance' | 'balanced' | 'quality';

export interface TryOnRecord {
  id: string;
  ownerId: string;
  productId: string;
  productTitle: string;
  category: TryOnCategory;
  mode: TryOnMode;
  garmentImageUrl: string;
  resultImageUrl: string;
  provider: 'fashn';
  status: 'completed' | 'failed';
  errorMessage?: string;
  createdAt: string;
}

export const DEFAULT_AVATAR_IDENTITY: AvatarIdentity = {
  face: {
    headWidth: 0,
    headHeight: 0,
    faceLength: 0.05,
    foreheadSize: 0,
    foreheadWidth: 0,
    jawWidth: -0.05,
    jawDefinition: 0.2,
    chinWidth: -0.05,
    chinLength: 0,
    cheekboneHeight: 0.2,
    cheekFullness: 0.05,
  },
  eyes: {
    size: 0.05,
    spacing: 0,
    shape: 0.1,
    depth: 0,
    angle: 0.05,
    colorHex: '#3B281E',
    lashIntensity: 0.45,
  },
  brows: {
    thickness: 0.1,
    position: 0,
    shape: 0.15,
    colorHex: '#231914',
  },
  nose: {
    width: 0.05,
    length: 0,
    bridge: 0.05,
    tip: 0.05,
    nostrilWidth: 0.05,
  },
  mouth: {
    lipFullness: 0.25,
    upperLipShape: 0.15,
    lowerLipShape: 0.2,
    width: 0.05,
    position: 0,
    colorHex: '#7A4842',
  },
  skin: {
    colorHex: '#7C4F35',
    undertone: 'warm',
    texture: 0.28,
    freckles: 0.08,
    facialMark: 'none',
    blush: 0.15,
    ageLines: 0.05,
    eyeshadowColor: '#5B3F33',
    eyeshadowIntensity: 0.1,
    eyeliner: 0.2,
    lipstickIntensity: 0.2,
  },
  hair: {
    style: 'afro_short',
    length: 1.0,
    volume: 1.0,
    hairline: 0,
    texture: 'coily',
    colorHex: '#1A1412',
  },
  beard: {
    beardStyle: 'none',
    mustacheStyle: 'none',
    sideburns: 'none',
    colorHex: '#1A1412',
  },
  body: {
    presentation: 'masculine',
    height: 1.0,
    build: 0.05,
    shoulders: 0.14,
    torsoLength: 0,
    chest: 0.1,
    waist: -0.06,
    hips: 0.0,
    armLength: 0,
    legLength: 0.05,
    muscle: 0.34,
  },
};

export const DEFAULT_OUTFIT: OutfitConfig = {
  innerTop: 'tee',
  innerTopColor: '#F5F3EE',
  midLayer: 'none',
  midLayerColor: '#4A524D',
  midLayerMaterial: 'auto',
  outerwear: 'varsity',
  outerwearColor: '#3A4B41',
  outerwearSecondaryColor: '#E6CFA7',
  bottom: 'cargo',
  bottomColor: '#1C201E',
  dress: 'none',
  dressColor: '#3A4B41',
  shoes: 'sneakers',
  shoeColor: '#1E2220',
  shoeAccentColor: '#F5F3EE',
  glasses: 'none',
  glassesColor: '#222B26',
  watch: 'classic',
  watchColor: '#D5BA8A',
  necklace: 'none',
  earrings: 'none',
  bracelet: 'none',
  headwear: 'none',
  headwearColor: '#3A4B41',
  bag: 'none',
  bagColor: '#3D2B22',
  tattoo: 'none',
  brandBadge: 'kladi',
  brandText: '',
  outerwearMaterial: 'auto',
  bottomMaterial: 'auto',
  clothingSize: 'M',
  fitEase: 'regular',
};

// -----------------------------------------------------------------------------
// Accounts, Preferences & Stylist
// -----------------------------------------------------------------------------
export interface PublicUser {
  id: string;
  email: string;
  displayName: string;
  role: UserRole;
  emailVerified: boolean;
  phoneKe: string;
  mfaEnabled?: boolean;
  marketingOptIn?: boolean;
  acceptedTermsAt?: string | null;
  ageConfirmedAt?: string | null;
  createdAt: string;
}

export interface CookieConsentRecord {
  id: string;
  userId: string | null;
  essential: true;
  preferences: boolean;
  analytics: boolean;
  policyVersion: string;
  ipHash: string;
  createdAt: string;
}

export interface UserProfileData {
  userId: string;
  displayName: string;
  bio: string;
  city: string;
  country: string;
  currency: string;
  updatedAt: string;
}

export interface UserPreferences {
  userId: string;
  preferredLanguage: LanguageCode;
  styleTags: string[];
  preferredSizes: string[];
  budgetMinKes: number;
  budgetMaxKes: number;
  favoriteColors: string[];
  emailNotifications: boolean;
  orderUpdates: boolean;
  updatedAt: string;
}

export interface StylistConfig {
  userId: string;
  stylistName: string;
  personality: 'editorial' | 'warm' | 'minimalist' | 'bold' | 'streetwear';
  voiceTone: 'refined' | 'casual' | 'direct' | 'playful';
  language: LanguageCode;
  climateCity: string;
  voiceGender?: 'female' | 'male';
  updatedAt: string;
}

export interface StylistMessage {
  id: string;
  conversationId: string;
  role: 'user' | 'assistant';
  content: string;
  attachmentDataUrl?: string;
  recommendedProductIds: string[];
  createdAt: string;
}

export interface StylistConversation {
  id: string;
  userId: string;
  title: string;
  isSaved: boolean;
  isIncognito: boolean;
  language: LanguageCode;
  createdAt: string;
  updatedAt: string;
  messageCount?: number;
}

// -----------------------------------------------------------------------------
// Marketplace, Cart, Orders, Seller & Admin
// -----------------------------------------------------------------------------
export interface ProductRecord {
  id: string;
  sellerId: string;
  sellerShopName: string;
  sku: string;
  title: string;
  slug: string;
  description: string;
  categorySlug: string;
  priceKes: number;
  compareAtPriceKes?: number | null;
  colors: string[];
  sizes: string[];
  materials: string;
  stockQuantity: number;
  status: ProductStatus;
  images: string[];
  avatarOutfitPatch?: Partial<OutfitConfig> | null;
  garmentCategory?: GarmentQualityCategory | null;
  fitType?: GarmentFitEase | null;
  garmentAssetUrl?: string | null;
  garmentAssetStatus?: GarmentAssetStatus;
  garmentCompatibility?: {
    supportedRigs: string[];
    requiresRiggedAvatar: boolean;
    notes?: string;
  } | null;
  garmentAsset?: GarmentAssetMetadata | null;
  isSampleCatalogue?: boolean;
  createdAt: string;
  updatedAt: string;
}

export interface ProductReview {
  id: string;
  productId: string;
  userId: string;
  authorName: string;
  rating: number;
  comment: string;
  status: 'published' | 'hidden' | 'flagged';
  createdAt: string;
}

export interface CartItemView {
  id: string;
  productId: string;
  title: string;
  image: string;
  sellerShopName: string;
  size: string;
  color: string;
  unitPriceKes: number;
  quantity: number;
  stockQuantity: number;
  lineTotalKes: number;
}

export interface OrderItemRecord {
  id: string;
  productId: string;
  sellerId: string;
  sellerShopName: string;
  titleSnapshot: string;
  imageSnapshot: string;
  unitPriceKes: number;
  size: string;
  color: string;
  quantity: number;
  lineTotalKes: number;
  fulfilmentStatus: FulfilmentStatus;
}

export interface OrderRecord {
  id: string;
  orderNumber: string;
  buyerId: string;
  buyerName: string;
  idempotencyKey?: string;
  status: OrderStatus;
  currency: 'KES';
  subtotalKes: number;
  deliveryFeeKes: number;
  platformFeeKes: number;
  totalKes: number;
  shippingFullName: string;
  shippingPhoneKe: string;
  shippingCounty: string;
  shippingAddress: string;
  trackingCode: string | null;
  items: OrderItemRecord[];
  subOrders?: SellerSubOrder[];
  payment?: PaymentRecord | null;
  commissionRateSnapshot?: number;
  taxKes?: number;
  isSandbox?: boolean;
  fraudScore?: number;
  fraudFlags?: string[];
  fraudStatus?: 'clear' | 'review';
  clientIpHash?: string;
  createdAt: string;
  updatedAt: string;
}

export interface PaymentRecord {
  id: string;
  orderId: string;
  provider: 'mpesa_daraja' | 'intasend' | 'bank_transfer' | 'sandbox_mock';
  providerEnv: 'sandbox' | 'live';
  providerRef: string;
  merchantRequestId?: string | null;
  mpesaReceiptNumber?: string | null;
  idempotencyKey: string;
  method: 'mpesa_stk' | 'card' | 'intasend' | 'bank_transfer' | 'sandbox_mock';
  phoneKe: string;
  amountKes: number;
  status: PaymentStatus;
  verificationStatus?: 'unverified' | 'verified' | 'failed';
  holdingStatus?: EscrowHoldingStatus;
  refundStatus?: 'none' | 'refund_pending' | 'partially_refunded' | 'refunded';
  isSimulated?: boolean;
  paidAt: string | null;
  createdAt: string;
  updatedAt: string;
}

export interface RefundRecord {
  id: string;
  orderId: string;
  orderNumber: string;
  requestedBy: string;
  amountKes: number;
  reason: string;
  status: 'requested' | 'approved' | 'rejected' | 'completed';
  adminNotes: string | null;
  createdAt: string;
  resolvedAt: string | null;
}

export interface SellerAccountRecord {
  id: string;
  userId: string;
  shopName: string;
  slug: string;
  description: string;
  location: string;
  businessType: 'independent_designer' | 'boutique' | 'tailor_atelier' | 'registered_brand';
  registrationNumber: string;
  kraPin: string;
  instagramUrl: string;
  status: SellerStatus;
  verificationStatus: VerificationStatus;
  commissionRate: number;
  availableBalanceKes: number;
  pendingBalanceKes: number;
  reviewNotes?: string | null;
  createdAt: string;
  updatedAt: string;
}

export interface SellerVerificationRecord {
  id: string;
  sellerId: string;
  provider: 'smile_id';
  providerJobId: string | null;
  idType: 'national_id' | 'passport' | 'business_cert';
  documentRef: string;
  documentName: string;
  status: VerificationStatus;
  reviewerNotes: string | null;
  submittedAt: string;
  verifiedAt: string | null;
}

export interface PayoutDestinationRecord {
  id: string;
  sellerId: string;
  method: 'mpesa' | 'bank_ke';
  accountLabel: string;
  maskedDestination: string;
  isDefault: boolean;
  createdAt: string;
}

export interface SellerPayoutRecord {
  id: string;
  sellerId: string;
  sellerShopName: string;
  destinationId: string;
  maskedDestination: string;
  idempotencyKey: string;
  amountKes: number;
  feeKes: number;
  netAmountKes: number;
  status: PayoutStatus;
  providerReference: string | null;
  adminNotes: string | null;
  requestedAt: string;
  processedAt: string | null;
}

export interface NotificationRecord {
  id: string;
  userId: string;
  title: string;
  body: string;
  category: string;
  isRead: boolean;
  linkPath: string | null;
  createdAt: string;
}

export interface AuditLogRecord {
  id: string;
  actorUserId: string | null;
  actorRole: string | null;
  action: string;
  entityType: string;
  entityId: string | null;
  metadata: Record<string, unknown>;
  createdAt: string;
}

export interface ProviderStatus {
  name: string;
  configured: boolean;
  mode: 'live' | 'sandbox' | 'unconfigured';
  note: string;
}

export interface PlatformCommerceSettings {
  commissionRate: number;
  inspectionWindowHours: number;
  sellerAcceptanceDeadlineHours: number;
  sellerDispatchDeadlineHours: number;
  deliveryOtpExpiryHours: number;
  defaultNairobiDeliveryKes: number;
  defaultOtherCountyDeliveryKes: number;
  updatedAt: string;
  updatedBy: string | null;
}

export interface SellerDeliveryZone {
  county: string;
  townOrZone?: string;
  feeKes: number;
  estimatedDays: string;
}

export interface SellerDeliveryConfig {
  sellerId: string;
  countiesServed: string[];
  zones: SellerDeliveryZone[];
  defaultFeeKes: number;
  sameDayAvailable: boolean;
  nextDayAvailable: boolean;
  collectionAvailable: boolean;
  collectionInstructions: string;
  estimatedDeliveryTime: string;
  updatedAt: string;
}

export interface SellerSubOrder {
  id: string;
  subOrderNumber: string;
  orderId: string;
  orderNumber: string;
  buyerId: string;
  buyerName: string;
  sellerId: string;
  sellerShopName: string;
  items: OrderItemRecord[];
  status:
    | 'pending_payment'
    | 'paid'
    | 'accepted'
    | 'rejected'
    | 'packed'
    | 'ready_for_collection'
    | 'dispatched'
    | 'in_transit'
    | 'out_for_delivery'
    | 'delivered'
    | 'completed'
    | 'disputed'
    | 'cancelled'
    | 'refunded'
    | 'partially_refunded';
  paymentStatus: PaymentStatus;
  holdingStatus: EscrowHoldingStatus;
  deliveryStatus: FulfilmentStatus;
  deliveryMode: DeliveryProviderMode;
  subtotalKes: number;
  deliveryFeeKes: number;
  taxKes: number;
  commissionRate: number;
  commissionKes: number;
  sellerEarningsKes: number;
  refundedProductAmountKes: number;
  refundedCommissionKes: number;
  refundedDeliveryFeeKes: number;
  totalKes: number;
  acceptanceDeadlineAt: string | null;
  dispatchDeadlineAt: string | null;
  acceptedAt: string | null;
  dispatchedAt: string | null;
  deliveredAt: string | null;
  inspectionEndsAt: string | null;
  buyerConfirmedAt: string | null;
  releasedAt: string | null;
  escrowHoldRef: string | null;
  isSimulated: boolean;
  delivery?: DeliveryRecord | null;
  activeDisputeId?: string | null;
  createdAt: string;
  updatedAt: string;
}

export interface DeliveryRecord {
  id: string;
  orderId: string;
  subOrderId: string;
  sellerId: string;
  mode: DeliveryProviderMode;
  providerName: string;
  deliveryMethod: 'boda_boda' | 'local_driver' | 'courier' | 'self_delivery' | 'collection' | 'kladi_rider';
  deliveryFeeKes: number;
  status: FulfilmentStatus;
  riderName: string | null;
  riderPhone: string | null;
  courierCompany: string | null;
  trackingNumber: string | null;
  dispatchDate: string | null;
  estimatedDeliveryDate: string | null;
  deliveredDate: string | null;
  deliveryNotes: string | null;
  proofOfDeliveryRef: string | null;
  otpVerifiedAt: string | null;
  createdAt: string;
  updatedAt: string;
}

export interface EscrowHoldRecord {
  id: string;
  orderId: string;
  subOrderId: string;
  provider: string;
  providerRef: string;
  amountKes: number;
  currency: 'KES';
  status: EscrowHoldingStatus;
  isSimulated: boolean;
  createdAt: string;
  updatedAt: string;
}

export interface DisputeRecord {
  id: string;
  orderId: string;
  orderNumber: string;
  subOrderId: string;
  subOrderNumber: string;
  buyerId: string;
  buyerName: string;
  sellerId: string;
  sellerShopName: string;
  category: DisputeCategory;
  description: string;
  buyerEvidence: string[];
  sellerResponse: string | null;
  sellerEvidence: string[];
  status: DisputeStatus;
  resolution: DisputeResolution | null;
  refundAmountKes: number | null;
  resolutionNotes: string | null;
  resolvedByAdminId: string | null;
  createdAt: string;
  updatedAt: string;
  resolvedAt: string | null;
}

export interface FinancialLedgerEntry {
  id: string;
  orderId: string | null;
  subOrderId: string | null;
  sellerId: string | null;
  buyerId: string | null;
  type: LedgerEntryType;
  direction: 'credit' | 'debit';
  amountKes: number;
  currency: 'KES';
  description: string;
  reference: string | null;
  isSimulated: boolean;
  metadata: Record<string, unknown>;
  createdAt: string;
}

export interface AdminFinancialSummary {
  commissionRate: number;
  grossMerchandiseValueKes: number;
  totalCompletedSalesKes: number;
  totalKladiCommissionKes: number;
  pendingCommissionKes: number;
  sellerPayableBalancesKes: number;
  fundsAwaitingDeliveryKes: number;
  fundsUnderDisputeKes: number;
  totalRefundsKes: number;
  totalCompletedPayoutsKes: number;
  deliveryChargesKes: number;
  processingFeesKes: number;
  escrowProviderFeesKes: number;
  netPlatformRevenueKes: number;
  currency: 'KES';
  isSandboxOnly: boolean;
}

