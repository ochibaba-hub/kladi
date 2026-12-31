import { z } from 'zod';

const idRegex = /^[a-zA-Z0-9_\-]{1,128}$/;
const hexRegex = /^#[0-9a-fA-F]{6}$/;
const kenyaPhoneRegex = /^(\+?254|0)[17]\d{8}$/;

export const safeIdSchema = z.string().regex(idRegex, 'Invalid identifier format');
export const hexColorSchema = z.string().regex(hexRegex, 'Color must be a 7-character hex value');
const unitSigned = z.number().min(-1).max(1);
const unit = z.number().min(0).max(1);

export const safeUrlSchema = z
  .string()
  .trim()
  .max(500)
  .refine(
    (val) => {
      if (!val) return true;
      if (val.startsWith('/')) return !val.startsWith('//');
      try {
        const parsed = new URL(val);
        return parsed.protocol === 'https:' || parsed.protocol === 'http:';
      } catch {
        return false;
      }
    },
    { message: 'URL must be a safe http(s) or root-relative path' }
  );

export const avatarIdentitySchema = z
  .object({
    face: z
      .object({
        headWidth: unitSigned,
        headHeight: unitSigned,
        faceLength: unitSigned,
        foreheadSize: unitSigned,
        foreheadWidth: unitSigned,
        jawWidth: unitSigned,
        jawDefinition: unitSigned,
        chinWidth: unitSigned,
        chinLength: unitSigned,
        cheekboneHeight: unitSigned,
        cheekFullness: unitSigned,
        earShape: unitSigned.optional(),
        faceShape: z.enum(['oval', 'round', 'square', 'heart', 'diamond', 'oblong']).optional(),
      })
      .strict(),
    eyes: z
      .object({
        size: unitSigned,
        spacing: unitSigned,
        shape: unitSigned,
        depth: unitSigned,
        angle: unitSigned,
        colorHex: hexColorSchema,
        lashIntensity: unit,
      })
      .strict(),
    brows: z
      .object({
        thickness: unitSigned,
        position: unitSigned,
        shape: unitSigned,
        colorHex: hexColorSchema,
      })
      .strict(),
    nose: z
      .object({
        width: unitSigned,
        length: unitSigned,
        bridge: unitSigned,
        tip: unitSigned,
        nostrilWidth: unitSigned,
      })
      .strict(),
    mouth: z
      .object({
        lipFullness: unitSigned,
        upperLipShape: unitSigned,
        lowerLipShape: unitSigned,
        width: unitSigned,
        position: unitSigned,
        colorHex: hexColorSchema,
      })
      .strict(),
    skin: z
      .object({
        colorHex: hexColorSchema,
        undertone: z.enum(['warm', 'neutral', 'cool', 'olive']),
        texture: unit,
        freckles: unit,
        facialMark: z.enum(['none', 'beauty_mark_left', 'beauty_mark_right', 'chin_mole', 'brow_scar']),
        blush: unit,
        ageLines: unit,
        eyeshadowColor: hexColorSchema,
        eyeshadowIntensity: unit,
        eyeliner: unit,
        lipstickIntensity: unit,
        complexion: z.enum(['matte', 'natural', 'dewy']).optional(),
      })
      .strict(),
    hair: z
      .object({
        style: z.enum([
          'taper_locs',
          'afro_short',
          'afro_full',
          'box_braids',
          'buzz_fade',
          'curly_shag',
          'wavy_bob',
          'long_straight',
          'long_wavy',
          'sleek_bun',
          'side_part',
          'bald',
          'low_fade',
          'mid_fade',
          'high_fade',
          'skin_fade',
          'taper_fade',
          'crew_cut',
          'textured_crop',
          'french_crop',
          'curly_top',
          'twists',
          'two_strand_twists',
          'starter_locs',
          'short_dreadlocks',
          'long_dreadlocks',
          'cornrows',
          'waves_360',
          'slick_back',
          'middle_part',
          'mullet',
          'textured_fringe',
          'knotless_braids',
          'cornrows_women',
          'locs_women',
          'twist_outs',
          'natural_curls',
          'bob_sleek',
          'pixie_cut',
          'layered_hair',
          'ponytail_high',
          'shoulder_length',
          'protective_updo',
        ]),
        length: z.number().min(0.4).max(1.8),
        volume: z.number().min(0.4).max(1.7),
        hairline: unitSigned,
        texture: z.enum(['straight', 'wavy', 'curly', 'coily']),
        colorHex: hexColorSchema,
        density: z.number().min(0.2).max(1.5).optional(),
        curlPattern: unit.optional(),
        parting: z.enum(['none', 'middle', 'left', 'right']).optional(),
        fadeHeight: unit.optional(),
        profileStyle: z.enum(['taper', 'clean', 'full']).optional(),
        highlightsEnabled: z.boolean().optional(),
        highlightColorHex: hexColorSchema.optional(),
      })
      .strict(),
    beard: z
      .object({
        beardStyle: z.enum(['none', 'stubble', 'goatee', 'short_beard', 'full_beard']),
        mustacheStyle: z.enum(['none', 'classic', 'thin', 'handlebar']),
        sideburns: z.enum(['none', 'short', 'medium', 'long']),
        colorHex: hexColorSchema,
      })
      .strict(),
    body: z
      .object({
        presentation: z.enum(['masculine', 'feminine', 'androgynous']),
        height: z.number().min(0.8).max(1.2),
        build: unitSigned,
        shoulders: unitSigned,
        torsoLength: unitSigned,
        chest: unitSigned,
        waist: unitSigned,
        hips: unitSigned,
        armLength: unitSigned,
        legLength: unitSigned,
        muscle: unit,
      })
      .strict(),
  })
  .strict();

export const outfitConfigSchema = z
  .object({
    innerTop: z.enum(['tee', 'shirt', 'sweater', 'sport_top', 'none']),
    innerTopColor: hexColorSchema,
    midLayer: z.enum(['none', 'hoodie', 'sweater', 'zip_track', 'shirt']).optional(),
    midLayerColor: hexColorSchema.optional(),
    midLayerMaterial: z
      .enum(['auto', 'wool', 'leather', 'suede', 'denim', 'nylon', 'linen', 'satin', 'cotton', 'fleece', 'silk', 'polyester'])
      .optional(),
    outerwear: z.enum(['none', 'varsity', 'hoodie', 'jacket', 'puffer', 'blazer', 'zip_track']),
    outerwearColor: hexColorSchema,
    outerwearSecondaryColor: hexColorSchema,
    bottom: z.enum(['cargo', 'jeans', 'trousers', 'joggers', 'shorts', 'sport_shorts', 'skirt']),
    bottomColor: hexColorSchema,
    dress: z.enum(['none', 'midi_dress']),
    dressColor: hexColorSchema,
    shoes: z.enum(['sneakers', 'boots', 'loafers', 'sandals', 'slides']),
    shoeColor: hexColorSchema,
    shoeAccentColor: hexColorSchema,
    glasses: z.enum(['none', 'round', 'rectangular', 'sunglasses']),
    glassesColor: hexColorSchema,
    watch: z.enum(['none', 'classic', 'metal']),
    watchColor: hexColorSchema,
    necklace: z.enum(['none', 'pendant', 'chain', 'pearls']),
    earrings: z.enum(['none', 'studs', 'hoops']),
    bracelet: z.enum(['none', 'cuff', 'beaded']),
    headwear: z.enum(['none', 'cap', 'beanie', 'bucket_hat', 'fedora']),
    headwearColor: hexColorSchema,
    bag: z.enum(['none', 'crossbody', 'tote']),
    bagColor: hexColorSchema,
    ring: z.enum(['none', 'band', 'signet']).optional(),
    belt: z.enum(['none', 'leather', 'braided']).optional(),
    scarf: z.enum(['none', 'draped', 'wrapped']).optional(),
    accessoryScale: z.number().min(0.6).max(1.5).optional(),
    accessoryOffsetY: z.number().min(-0.08).max(0.08).optional(),
    tattoo: z.enum(['none', 'forearm_band', 'sleeve_geo']),
    brandBadge: z.enum(['none', 'kladi', 'kld', 'nbi', 'savannah', 'atelier', 'custom']).optional(),
    brandText: z.string().trim().max(12).optional(),
    outerwearMaterial: z
      .enum(['auto', 'wool', 'leather', 'suede', 'denim', 'nylon', 'linen', 'satin', 'cotton', 'fleece', 'silk', 'polyester'])
      .optional(),
    bottomMaterial: z
      .enum(['auto', 'wool', 'leather', 'suede', 'denim', 'nylon', 'linen', 'satin', 'cotton', 'fleece', 'silk', 'polyester'])
      .optional(),
    clothingSize: z.enum(['XS', 'S', 'M', 'L', 'XL']).optional(),
    fitEase: z.enum(['slim', 'regular', 'oversized']).optional(),
  })
  .strict();

export const saveAvatarSchema = z.object({
  id: safeIdSchema.optional(),
  name: z.string().trim().min(1).max(48),
  source: z.enum(['default', 'photo', 'custom', 'template', 'avaturn', 'external']).default('custom'),
  identityNotes: z.string().max(500).default(''),
  activeOutfitId: safeIdSchema.nullable().optional(),
  externalProvider: z.enum(['avaturn', 'generic_photo_to_3d', 'local_parametric']).optional(),
  externalAvatarId: z.string().max(128).nullable().optional(),
  glbUrl: safeUrlSchema.nullable().optional(),
  identity: avatarIdentitySchema,
  lastOutfit: outfitConfigSchema,
});

export const saveOutfitSchema = z.object({
  id: safeIdSchema.optional(),
  name: z.string().trim().min(1).max(48),
  outfit: outfitConfigSchema,
});

export const saveHairstyleSchema = z.object({
  id: safeIdSchema.optional(),
  name: z.string().trim().min(1).max(48),
  isFavorite: z.boolean().optional(),
  hair: avatarIdentitySchema.shape.hair,
});

export const avatarGenerateSchema = z.object({
  frontBase64: z.string().min(64).max(5_500_000),
  frontMimeType: z.enum(['image/jpeg', 'image/png', 'image/webp']),
  sideLeftBase64: z.string().min(64).max(5_500_000).optional(),
  sideLeftMimeType: z.enum(['image/jpeg', 'image/png', 'image/webp']).optional(),
  sideRightBase64: z.string().min(64).max(5_500_000).optional(),
  sideRightMimeType: z.enum(['image/jpeg', 'image/png', 'image/webp']).optional(),
  fullBodyBase64: z.string().min(64).max(5_500_000).optional(),
  fullBodyMimeType: z.enum(['image/jpeg', 'image/png', 'image/webp']).optional(),
  bodyType: z.enum(['male', 'female']).default('male'),
  telephoto: z.boolean().optional(),
});

export const tryOnGenerateSchema = z.object({
  productId: z.string().trim().min(1).max(128),
  personImageBase64: z.string().min(64).max(11_000_000),
  personImageMimeType: z.enum(['image/jpeg', 'image/png', 'image/webp']),
  category: z.enum(['auto', 'tops', 'bottoms', 'one-pieces']).default('auto'),
  mode: z.enum(['performance', 'balanced', 'quality']).default('balanced'),
});

export const registerSchema = z.object({
  email: z.string().trim().email().max(160),
  password: z.string().min(8, 'Password must be at least 8 characters').max(128),
  displayName: z.string().trim().min(2).max(80),
  phoneKe: z
    .string()
    .trim()
    .optional()
    .refine((v) => !v || kenyaPhoneRegex.test(v), 'Enter a valid Kenyan phone number (e.g. 0712345678)'),
  acceptedTerms: z.boolean().optional(),
  ageConfirmed: z.boolean().optional(),
  marketingOptIn: z.boolean().optional(),
  turnstileToken: z.string().max(4096).optional(),
});

export const loginSchema = z.object({
  email: z.string().trim().email().max(160),
  password: z.string().min(1).max(128),
  turnstileToken: z.string().max(4096).optional(),
});

export const forgotPasswordSchema = z.object({
  email: z.string().trim().email().max(160),
});

export const resetPasswordSchema = z.object({
  token: z.string().trim().min(24).max(200),
  newPassword: z.string().min(8).max(128),
});

export const changePasswordSchema = z.object({
  currentPassword: z.string().min(1).max(128),
  newPassword: z.string().min(8).max(128),
});

export const profileUpdateSchema = z.object({
  displayName: z.string().trim().min(2).max(80).optional(),
  bio: z.string().trim().max(400).optional(),
  city: z.string().trim().min(1).max(80).optional(),
  country: z.string().trim().min(1).max(80).optional(),
  phoneKe: z
    .string()
    .trim()
    .optional()
    .refine((v) => !v || kenyaPhoneRegex.test(v), 'Invalid Kenyan phone number'),
});

export const preferencesUpdateSchema = z.object({
  preferredLanguage: z.enum(['en', 'sw']).optional(),
  styleTags: z.array(z.string().trim().min(1).max(32)).max(16).optional(),
  preferredSizes: z.array(z.string().trim().min(1).max(16)).max(12).optional(),
  budgetMinKes: z.number().int().min(0).max(500000).optional(),
  budgetMaxKes: z.number().int().min(0).max(1000000).optional(),
  favoriteColors: z.array(z.string().trim().min(1).max(32)).max(12).optional(),
  emailNotifications: z.boolean().optional(),
  orderUpdates: z.boolean().optional(),
});

export const stylistConfigSchema = z.object({
  stylistName: z.string().trim().min(1).max(40).optional(),
  personality: z.enum(['editorial', 'warm', 'minimalist', 'bold', 'streetwear']).optional(),
  voiceTone: z.enum(['refined', 'casual', 'direct', 'playful']).optional(),
  language: z.enum(['en', 'sw']).optional(),
  climateCity: z.string().trim().min(2).max(60).optional(),
  voiceGender: z.enum(['female', 'male']).optional(),
});

export const stylistChatSchema = z.object({
  conversationId: z.string().trim().min(1).max(128).optional(),
  message: z.string().trim().min(1).max(2000),
  language: z.enum(['en', 'sw']).default('en'),
  incognito: z.boolean().default(false),
  voiceMode: z.boolean().optional(),
  voiceGender: z.enum(['female', 'male']).optional(),
  history: z
    .array(
      z.object({
        role: z.enum(['user', 'assistant']),
        content: z.string().max(2000),
      })
    )
    .max(10)
    .optional(),
  location: z
    .object({
      latitude: z.number().min(-90).max(90),
      longitude: z.number().min(-180).max(180),
      city: z.string().trim().max(80).optional(),
    })
    .optional(),
  imageBase64: z.string().max(4_500_000).optional(),
  imageMimeType: z.enum(['image/jpeg', 'image/png', 'image/webp']).optional(),
});

export const stylistTtsSchema = z.object({
  text: z.string().trim().min(1).max(1600),
  voiceGender: z.enum(['female', 'male']).default('female'),
  language: z.enum(['en', 'sw']).default('en'),
  voiceName: z.enum(['Kore', 'Zephyr', 'Charon', 'Puck', 'Fenrir']).optional(),
});

export const sellerApplySchema = z.object({
  shopName: z.string().trim().min(2).max(80),
  description: z.string().trim().min(10).max(1000),
  location: z.string().trim().min(2).max(120),
  businessType: z.enum(['independent_designer', 'boutique', 'tailor_atelier', 'registered_brand']),
  registrationNumber: z.string().trim().max(64).default(''),
  kraPin: z.string().trim().max(32).default(''),
  instagramUrl: safeUrlSchema.default(''),
});

export const sellerVerificationSchema = z.object({
  idType: z.enum(['national_id', 'passport', 'business_cert']),
  documentName: z.string().trim().min(2).max(120),
  documentBase64: z.string().min(16).max(5_000_000),
  documentMimeType: z.enum(['image/jpeg', 'image/png', 'image/webp', 'application/pdf']),
});

export const productCreateSchema = z.object({
  title: z.string().trim().min(2).max(120),
  sku: z.string().trim().min(2).max(40),
  description: z.string().trim().min(10).max(3000),
  categorySlug: z.enum(['outerwear', 'knitwear', 'trousers', 'dresses', 'tops', 'footwear', 'accessories']),
  priceKes: z.number().min(50).max(2_000_000),
  compareAtPriceKes: z.number().min(50).max(2_000_000).nullable().optional(),
  colors: z.array(z.string().trim().min(1).max(32)).min(1).max(10),
  sizes: z.array(z.string().trim().min(1).max(16)).min(1).max(12),
  materials: z.string().trim().max(240).default(''),
  stockQuantity: z.number().int().min(0).max(10000),
  images: z.array(safeUrlSchema).max(6).default([]),
  imageUploadBase64: z.string().max(4_500_000).optional(),
  imageUploadMimeType: z.enum(['image/jpeg', 'image/png', 'image/webp']).optional(),
});

export const cartAddSchema = z.object({
  productId: z.string().trim().min(1).max(128),
  size: z.string().trim().min(1).max(16).default('M'),
  color: z.string().trim().min(1).max(32).default('Feldgrau'),
  quantity: z.number().int().min(1).max(20).default(1),
});

export const orderCreateSchema = z.object({
  idempotencyKey: z.string().trim().min(8).max(120),
  shippingFullName: z.string().trim().min(2).max(100),
  shippingPhoneKe: z.string().trim().regex(kenyaPhoneRegex, 'Enter a valid Kenyan phone number (07XX or +2547XX)'),
  shippingCounty: z.string().trim().min(2).max(60),
  shippingAddress: z.string().trim().min(5).max(240),
  paymentMethod: z.enum(['mpesa_stk', 'intasend', 'bank_transfer', 'sandbox_mock']).default('mpesa_stk'),
});

export const refundRequestSchema = z.object({
  reason: z.string().trim().min(5).max(500),
});

export const payoutDestinationSchema = z.object({
  method: z.enum(['mpesa', 'bank_ke']),
  accountLabel: z.string().trim().min(2).max(80),
  mpesaPhoneKe: z.string().trim().optional(),
  bankName: z.string().trim().max(80).optional(),
  bankAccountNumber: z.string().trim().max(40).optional(),
});

export const payoutRequestSchema = z.object({
  destinationId: z.string().trim().min(1).max(128),
  amountKes: z.number().min(500).max(5_000_000),
  idempotencyKey: z.string().trim().min(8).max(120),
});

export const reviewCreateSchema = z.object({
  rating: z.number().int().min(1).max(5),
  comment: z.string().trim().min(4).max(1000),
});

export const deliveryQuoteSchema = z.object({
  county: z.string().trim().min(2).max(60),
  town: z.string().trim().max(120).optional(),
});

export const sellerDeliveryConfigSchema = z.object({
  countiesServed: z.array(z.string().trim().min(2).max(60)).min(1).max(47),
  zones: z
    .array(
      z.object({
        county: z.string().trim().min(2).max(60),
        townOrZone: z.string().trim().max(80).optional(),
        feeKes: z.number().min(0).max(50000),
        estimatedDays: z.string().trim().min(1).max(60),
      })
    )
    .max(60)
    .default([]),
  defaultFeeKes: z.number().min(0).max(50000),
  sameDayAvailable: z.boolean().default(false),
  nextDayAvailable: z.boolean().default(true),
  collectionAvailable: z.boolean().default(false),
  collectionInstructions: z.string().trim().max(300).default(''),
  estimatedDeliveryTime: z.string().trim().min(2).max(80).default('1–3 business days'),
});

export const subOrderActionSchema = z.object({
  action: z.enum([
    'accept',
    'reject',
    'pack',
    'ready_for_collection',
    'dispatch',
    'in_transit',
    'out_for_delivery',
    'delivery_failed',
    'returned_to_seller',
  ]),
  reason: z.string().trim().max(400).optional(),
  deliveryMethod: z
    .enum(['boda_boda', 'local_driver', 'courier', 'self_delivery', 'collection', 'kladi_rider'])
    .optional(),
  riderName: z.string().trim().max(80).optional(),
  riderPhone: z.string().trim().max(24).optional(),
  courierCompany: z.string().trim().max(80).optional(),
  trackingNumber: z.string().trim().max(80).optional(),
  estimatedDeliveryDate: z.string().trim().max(60).optional(),
  deliveryNotes: z.string().trim().max(400).optional(),
});

export const deliveryOtpVerifySchema = z.object({
  otp: z.string().trim().regex(/^\d{6}$/, 'Enter the 6-digit delivery OTP.'),
});

export const disputeCreateSchema = z.object({
  subOrderId: z.string().trim().min(1).max(128),
  category: z.enum([
    'never_arrived',
    'never_dispatched',
    'wrong_item',
    'damaged_item',
    'missing_items',
    'significantly_different',
    'suspected_fraud',
    'other',
  ]),
  description: z.string().trim().min(10).max(1200),
  evidence: z.array(z.string().trim().max(300)).max(8).default([]),
});

export const disputeEvidenceSchema = z.object({
  note: z.string().trim().min(3).max(800).optional(),
  evidence: z.array(z.string().trim().max(300)).max(6).default([]),
});

export const disputeResolveSchema = z.object({
  resolution: z.enum([
    'full_refund',
    'partial_refund',
    'release_seller_payout',
    'return_and_refund',
    'further_investigation',
  ]),
  refundAmountKes: z.number().min(0).max(10_000_000).optional(),
  notes: z.string().trim().min(3).max(600),
});

export const platformSettingsUpdateSchema = z.object({
  commissionRate: z.number().min(0).max(0.35).optional(),
  inspectionWindowHours: z.number().int().min(1).max(336).optional(),
  sellerAcceptanceDeadlineHours: z.number().int().min(1).max(168).optional(),
  sellerDispatchDeadlineHours: z.number().int().min(1).max(720).optional(),
  deliveryOtpExpiryHours: z.number().int().min(1).max(336).optional(),
  defaultNairobiDeliveryKes: z.number().int().min(0).max(50000).optional(),
  defaultOtherCountyDeliveryKes: z.number().int().min(0).max(50000).optional(),
});

export const sandboxPaymentSimulateSchema = z.object({
  orderId: z.string().trim().min(1).max(128),
  outcome: z.enum(['paid', 'failed']),
  receiptRef: z.string().trim().max(64).optional(),
});

export function normalizeKenyaPhone(raw: string): string {
  const digits = raw.replace(/[^\d+]/g, '');
  if (digits.startsWith('+254')) return digits.slice(1);
  if (digits.startsWith('254')) return digits;
  if (digits.startsWith('0') && digits.length === 10) return '254' + digits.slice(1);
  return digits;
}

export function formatKes(amount: number): string {
  return `KES ${Math.round(amount).toLocaleString('en-KE')}`;
}
