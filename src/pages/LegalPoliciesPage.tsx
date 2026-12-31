import { useEffect, useState } from 'react';
import { Link, useSearchParams } from 'react-router-dom';
import {
  Accessibility,
  Building2,
  CheckCircle2,
  Clock,
  Cookie,
  FileText,
  MailX,
  RotateCcw,
  Scale,
  ShieldCheck,
} from 'lucide-react';
import { apiFetch } from '../lib/api';

type PolicyTab =
  | 'privacy'
  | 'terms'
  | 'refunds'
  | 'cookies'
  | 'accessibility'
  | 'dmca'
  | 'business'
  | 'unsubscribe';

interface SecurityStatus {
  cspEnabled: boolean;
  hstsEnabledOnHttps: boolean;
  secureCookiesConfigured: boolean;
  pciOffloading: boolean;
  paymentGatewayMode: string;
  cardCredentialsStoredOnServer: boolean;
  webhookSignatureVerification: boolean;
  turnstileConfigured: boolean;
  adminMfaRequired: boolean;
  piiEncryptionKeyConfigured: boolean;
  dataRetentionDays: number;
  businessDetails: {
    legalName: string;
    email: string;
    address: string;
    registrationNumber: string;
  };
  thirdPartySdks: { name: string; purpose: string; dataShared: string }[];
}

const TABS: { id: PolicyTab; label: string; to: string; icon: typeof ShieldCheck }[] = [
  { id: 'privacy', label: 'Privacy Policy', to: '/privacy', icon: ShieldCheck },
  { id: 'terms', label: 'Terms of Service', to: '/terms', icon: FileText },
  { id: 'refunds', label: 'Refund & Returns', to: '/refunds', icon: RotateCcw },
  { id: 'cookies', label: 'Cookie Policy', to: '/cookies', icon: Cookie },
  { id: 'accessibility', label: 'Accessibility', to: '/accessibility', icon: Accessibility },
  { id: 'dmca', label: 'Copyright / DMCA', to: '/dmca', icon: Scale },
  { id: 'business', label: 'Business & Trust', to: '/business', icon: Building2 },
  { id: 'unsubscribe', label: 'Unsubscribe', to: '/unsubscribe', icon: MailX },
];

export default function LegalPoliciesPage({ activeTab }: { activeTab: PolicyTab }) {
  const [status, setStatus] = useState<SecurityStatus | null>(null);
  const [searchParams] = useSearchParams();
  const [unsubToken, setUnsubToken] = useState(searchParams.get('token') || '');
  const [unsubState, setUnsubState] = useState<'idle' | 'loading' | 'done' | 'error'>('idle');
  const [unsubMessage, setUnsubMessage] = useState('');

  useEffect(() => {
    apiFetch<SecurityStatus>('/api/security/status')
      .then(setStatus)
      .catch(() => {});
  }, []);

  useEffect(() => {
    const token = searchParams.get('token');
    if (activeTab === 'unsubscribe' && token) {
      setUnsubToken(token);
      setUnsubState('loading');
      apiFetch<{ message: string }>(`/api/emails/unsubscribe?token=${encodeURIComponent(token)}`)
        .then((res) => {
          setUnsubState('done');
          setUnsubMessage(res.message);
        })
        .catch((err) => {
          setUnsubState('error');
          setUnsubMessage(err instanceof Error ? err.message : 'Unable to process unsubscribe link.');
        });
    }
  }, [activeTab, searchParams]);

  async function handleManualUnsubscribe() {
    setUnsubState('loading');
    setUnsubMessage('');
    try {
      const res = await apiFetch<{ message: string }>('/api/emails/unsubscribe', {
        method: 'POST',
        json: unsubToken.trim() ? { token: unsubToken.trim() } : {},
      });
      setUnsubState('done');
      setUnsubMessage(res.message);
    } catch (err) {
      setUnsubState('error');
      setUnsubMessage(err instanceof Error ? err.message : 'Sign in or paste a valid unsubscribe token.');
    }
  }

  const business = status?.businessDetails || {
    legalName: 'KLADI Kenya Ltd',
    email: 'privacy@kladi.co.ke',
    address: 'Nairobi, Kenya',
    registrationNumber: 'Pending filing update',
  };

  return (
    <div className="max-w-5xl mx-auto px-5 md:px-10 py-10 space-y-8">
      <header className="space-y-2 border-b border-[#DDD8CB] pb-6">
        <p className="text-[11px] uppercase tracking-[0.2em] text-[#3A4B41] font-medium">
          Legal, Transparency &amp; Security
        </p>
        <h1 className="font-display text-4xl text-[#2B3830]">KLADI Trust Centre</h1>
        <p className="text-sm text-[#4A534E] max-w-2xl">
          Clear policies aligned with the Kenya Data Protection Act 2019 (ODPC), transparent pricing with no hidden fees, and honest disclosure of our security controls and third-party services.
        </p>
      </header>

      <nav aria-label="Legal policy sections" className="flex flex-wrap gap-2">
        {TABS.map((t) => {
          const Icon = t.icon;
          const active = t.id === activeTab;
          return (
            <Link
              key={t.id}
              to={t.to}
              className={`inline-flex items-center gap-1.5 px-3.5 py-2 rounded-md text-xs font-medium border transition-colors ${
                active
                  ? 'bg-[#3A4B41] text-[#F7F5EF] border-[#3A4B41]'
                  : 'bg-white text-[#2B3830] border-[#DDD8CB] hover:bg-[#EFECE3]'
              }`}
            >
              <Icon className="w-3.5 h-3.5" aria-hidden="true" />
              {t.label}
            </Link>
          );
        })}
      </nav>

      <section className="kladi-liquid-glass rounded-xl p-6 md:p-8 space-y-6 text-sm leading-relaxed text-[#2D3631]">
        {activeTab === 'privacy' && (
          <>
            <div className="space-y-2">
              <h2 className="font-display text-3xl text-[#2B3830]">Privacy Policy</h2>
              <p className="text-xs text-[#4A534E]">Effective Date: January 2026 · Aligned with Kenya Data Protection Act 2019 (ODPC)</p>
            </div>
            <div className="space-y-4">
              <div>
                <h3 className="font-semibold text-[#222B26]">1. Data Minimisation — Only What We Need</h3>
                <p>We collect only the information needed to operate your account, fulfill orders, and provide styling features you explicitly invoke: display name, email address, optional Kenyan phone number for delivery/M-Pesa checkout, shipping county/address when ordering, and saved avatar/outfit configurations.</p>
              </div>
              <div>
                <h3 className="font-semibold text-[#222B26]">2. What We Never Store</h3>
                <p>KLADI never stores raw payment card numbers, CVVs, or M-Pesa PINs. All payments are offloaded to PCI-DSS-compliant hosted gateways or Safaricom Daraja STK Push APIs. Your 3D <code>.glb</code> avatar file stays inside your own browser storage.</p>
              </div>
              <div>
                <h3 className="font-semibold text-[#222B26]">3. Age &amp; Minor Protection</h3>
                <p>Accounts are intended for users aged 18 and older, or minors aged 13–17 using the platform with verified parent or guardian consent. Children under 13 may not register an account.</p>
              </div>
              <div>
                <h3 className="font-semibold text-[#222B26]">4. Retention, Access &amp; Deletion Rights</h3>
                <p>Active account data is retained for up to {status?.dataRetentionDays ?? 365} days after last activity unless a shorter deletion is requested. You can download a full JSON copy of your personal data or permanently delete your account (anonymising order PII while preserving mandatory tax/ledger records) from your{' '}
                  <Link to="/account" className="underline text-[#3A4B41] font-medium">Account Settings</Link>.
                </p>
              </div>
              <div>
                <h3 className="font-semibold text-[#222B26]">5. Audited Third-Party SDKs &amp; Processors</h3>
                <div className="mt-2 overflow-x-auto border border-[#DDD8CB] rounded-lg bg-white/80">
                  <table className="w-full text-left text-xs">
                    <thead className="bg-[#EFECE3] text-[#2B3830]">
                      <tr>
                        <th className="px-3 py-2 font-semibold">Provider</th>
                        <th className="px-3 py-2 font-semibold">Purpose</th>
                        <th className="px-3 py-2 font-semibold">Data Shared</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-[#DDD8CB]">
                      {(status?.thirdPartySdks || []).map((sdk) => (
                        <tr key={sdk.name}>
                          <td className="px-3 py-2 font-medium text-[#222B26]">{sdk.name}</td>
                          <td className="px-3 py-2">{sdk.purpose}</td>
                          <td className="px-3 py-2 text-[#4A534E]">{sdk.dataShared}</td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              </div>
              <div>
                <h3 className="font-semibold text-[#222B26]">6. Data Protection Officer &amp; Breach Notification</h3>
                <p>KLADI designates a Data Protection Officer (DPO) contactable via <span className="font-medium text-[#2B3830]">{business.email}</span>. Under the Kenya Data Protection Act 2019, in the event of a confirmed personal-data breach likely to create risk to individuals, KLADI will notify the Office of the Data Protection Commissioner (ODPC) and affected users without undue delay and within <strong>72 hours</strong> of becoming aware, including mitigation steps taken.</p>
              </div>
              <div>
                <h3 className="font-semibold text-[#222B26]">7. Vendor Data Processing Agreements (DPAs)</h3>
                <p>External processors are limited to those listed above. Before processing live production customer traffic on a custom domain, written DPAs and cross-border transfer safeguards should be executed with each active vendor.</p>
              </div>
              <div>
                <h3 className="font-semibold text-[#222B26]">8. Contact Our Privacy Team</h3>
                <p>Email <span className="font-medium text-[#2B3830]">{business.email}</span> to exercise your data access, rectification, portability, objection, or deletion rights with {business.legalName}.</p>
              </div>
            </div>
          </>
        )}

        {activeTab === 'terms' && (
          <>
            <div className="space-y-2">
              <h2 className="font-display text-3xl text-[#2B3830]">Terms of Service</h2>
              <p className="text-xs text-[#4A534E]">Governed by the laws of the Republic of Kenya</p>
            </div>
            <div className="space-y-4">
              <div>
                <h3 className="font-semibold text-[#222B26]">1. Clickwrap Agreement, Accounts &amp; Honest Use</h3>
                <p>By checking the consent box and creating an account (or completing a purchase), you agree to these Terms of Service and our Privacy Policy. You must be 18+ (or 13–17 with verified parent/guardian consent) to register. You are responsible for safeguarding your password and authenticator-app 2FA backup codes.</p>
              </div>
              <div>
                <h3 className="font-semibold text-[#222B26]">2. Pricing Transparency &amp; No Hidden Fees</h3>
                <p>All product prices are shown in KES. Delivery fees are calculated per seller and county before you confirm checkout. KLADI charges buyers KES 0 in hidden checkout fees, avoids drip pricing, and does not enrol customers in hidden auto-renewals.</p>
              </div>
              <div>
                <h3 className="font-semibold text-[#222B26]">3. Sample Catalogue, Honest Reviews &amp; Anti-Spam</h3>
                <p>Preview items clearly marked as sample catalogue listings exist for demonstration and virtual try-on testing. Reviews must reflect genuine customer experience; fabricated or incentivised reviews are prohibited. Marketing communications include clear unsubscribe links on <Link to="/unsubscribe" className="underline text-[#3A4B41] font-medium">/unsubscribe</Link>.</p>
              </div>
              <div>
                <h3 className="font-semibold text-[#222B26]">4. AI Styling &amp; Virtual Try-On Disclaimer</h3>
                <p>AI Stylist suggestions, 3D garments, and photographic try-on renders are automated styling and visual fit guides provided “as is”. Actual fabric drape, colour lighting, sizing, and availability may vary slightly across screens and handcrafted garments. Do not treat AI outputs as professional, legal, or guaranteed sizing advice.</p>
              </div>
              <div>
                <h3 className="font-semibold text-[#222B26]">5. Acceptable Use &amp; Termination</h3>
                <p>You may not abuse APIs, attempt unauthorised access, scrape accounts, upload unlawful or malicious files, impersonate brands, or submit fraudulent orders. KLADI may suspend or terminate accounts that materially breach these Terms or pose a security or fraud risk, while preserving order dispute records required by law.</p>
              </div>
              <div>
                <h3 className="font-semibold text-[#222B26]">6. Image &amp; Asset Licensing</h3>
                <p>Product photography and editorial imagery used on KLADI are either seller-owned, generated in-house for KLADI, or sourced under valid commercial licenses with no unattributed third-party stock assets.</p>
              </div>
              <div>
                <h3 className="font-semibold text-[#222B26]">7. Limitation of Liability &amp; Severability</h3>
                <p>To the maximum extent permitted by Kenyan law, KLADI’s total aggregate liability arising from a transaction is limited to the fees paid to KLADI for the specific order giving rise to the claim, excluding indirect or consequential losses. If any clause of these Terms is found unenforceable, the remaining clauses continue in full effect.</p>
              </div>
              <div>
                <h3 className="font-semibold text-[#222B26]">8. Governing Law &amp; Dispute Resolution</h3>
                <p>These Terms are governed by the laws of the Republic of Kenya. Parties will first attempt good-faith resolution via {business.email}. Unresolved disputes may be referred to mediation or binding arbitration seated in Nairobi, Kenya, without limiting mandatory consumer rights under Kenyan law.</p>
              </div>
            </div>
          </>
        )}

        {activeTab === 'refunds' && (
          <>
            <div className="space-y-2">
              <h2 className="font-display text-3xl text-[#2B3830]">Refund &amp; Returns Policy</h2>
              <p className="text-xs text-[#4A534E]">Buyer-protection holding with clear inspection windows</p>
            </div>
            <div className="space-y-4">
              <div>
                <h3 className="font-semibold text-[#222B26]">1. Conditional Fund Holding (Buyer Protection)</h3>
                <p>When live payments are active, customer payments are held until delivery is confirmed with a one-time delivery code and the post-delivery inspection window closes without an open dispute.</p>
              </div>
              <div>
                <h3 className="font-semibold text-[#222B26]">2. Eligible Returns &amp; Refunds</h3>
                <p>You may request a full or partial refund if an item never arrives, is never dispatched, arrives damaged, is missing pieces, or is significantly different from its listing. Submit requests directly from your{' '}
                  <Link to="/orders" className="underline text-[#3A4B41] font-medium">Orders page</Link>.
                </p>
              </div>
              <div>
                <h3 className="font-semibold text-[#222B26]">3. Zero Hidden Refund Penalties</h3>
                <p>Approved full refunds return the product subtotal paid in KES (and delivery fees where the seller failed to dispatch or sent a defective/incorrect item). Commission charged to the seller is reversed proportionally.</p>
              </div>
              <div>
                <h3 className="font-semibold text-[#222B26]">4. Sandbox Notice</h3>
                <p>When operating in sandbox mode ({status?.paymentGatewayMode === 'live_gateway' ? 'Live payments enabled' : 'No real money currently charged'}), checkout and refund flows demonstrate end-to-end protection without moving real funds.</p>
              </div>
            </div>
          </>
        )}

        {activeTab === 'cookies' && (
          <>
            <div className="space-y-2">
              <h2 className="font-display text-3xl text-[#2B3830]">Cookie Policy</h2>
              <p className="text-xs text-[#4A534E]">No dark patterns, no cross-site ad trackers</p>
            </div>
            <div className="space-y-4">
              <p>We keep browser storage minimal and transparent:</p>
              <ul className="list-disc pl-5 space-y-1.5">
                <li><strong>Essential session cookie (<code>kladi_session</code>):</strong> HttpOnly, Secure (on HTTPS), protects your authenticated session. Cannot be disabled while signed in.</li>
                <li><strong>Consent preference (<code>kladi_cookie_consent_v1</code>):</strong> Stores your Accept/Reject/Custom cookie choice locally so you are not repeatedly prompted.</li>
                <li><strong>Avatar local storage:</strong> Keeps your uploaded 3D <code>.glb</code> file on your device so it loads seamlessly across studio tabs without leaving your browser.</li>
              </ul>
              <button
                type="button"
                onClick={() => window.dispatchEvent(new CustomEvent('kladi:open-cookie-settings'))}
                className="inline-flex items-center gap-2 px-4 py-2 rounded-md bg-[#3A4B41] text-[#F7F5EF] text-xs font-medium hover:bg-[#2B3830] transition-colors"
              >
                <Cookie className="w-3.5 h-3.5" aria-hidden="true" /> Manage Cookie Preferences
              </button>
            </div>
          </>
        )}

        {activeTab === 'accessibility' && (
          <>
            <div className="space-y-2">
              <h2 className="font-display text-3xl text-[#2B3830]">Accessibility Statement</h2>
              <p className="text-xs text-[#4A534E]">Our commitment to WCAG 2.1 / 2.2 Level AA usability</p>
            </div>
            <div className="space-y-4">
              <div>
                <h3 className="font-semibold text-[#222B26]">1. Conformance Goal</h3>
                <p>KLADI strives to conform with <strong>WCAG 2.1 / 2.2 Level AA</strong> guidelines across core shopping, checkout, AI Stylist chat, and Trust Centre journeys. Key safeguards include keyboard-accessible controls, visible focus rings, a skip-to-content link, reduced-motion support, clear form labels, semantic headings, and descriptive image alternative text.</p>
              </div>
              <div>
                <h3 className="font-semibold text-[#222B26]">2. Known Limitations</h3>
                <p>The interactive 3D Avatar Studio renders real-time WebGL scenes which are not natively perceivable to screen readers. Where possible, product measurements, sizing options, and purchase actions remain available in standard HTML views on each product page.</p>
              </div>
              <div>
                <h3 className="font-semibold text-[#222B26]">3. Accessibility Feedback Channel</h3>
                <p>If you encounter a barrier or need product or order details in an alternative format, email <span className="font-medium text-[#2B3830]">{business.email}</span> with the subject line <em>“Accessibility Feedback”</em> and the page URL. We aim to respond within 3 business days.</p>
              </div>
            </div>
          </>
        )}

        {activeTab === 'dmca' && (
          <>
            <div className="space-y-2">
              <h2 className="font-display text-3xl text-[#2B3830]">Copyright &amp; DMCA Notice-and-Takedown</h2>
              <p className="text-xs text-[#4A534E]">Intellectual property protection for designers, photographers, and brands</p>
            </div>
            <div className="space-y-4">
              <div>
                <h3 className="font-semibold text-[#222B26]">1. Reporting Alleged Infringement</h3>
                <p>If you believe a seller listing, photograph, or uploaded asset on KLADI infringes your copyright or trademark, send a written notice to <span className="font-medium text-[#2B3830]">{business.email}</span> including:</p>
                <ul className="list-disc pl-5 mt-1.5 space-y-1">
                  <li>Identification of the copyrighted work or mark claimed to be infringed.</li>
                  <li>The exact KLADI URL(s) where the disputed material appears.</li>
                  <li>Your full name, organisation, email address, and phone number.</li>
                  <li>A good-faith statement that the use is not authorised by the rights owner, its agent, or the law.</li>
                  <li>A statement under penalty of perjury that your notice is accurate and that you are authorised to act for the owner, signed physically or electronically.</li>
                </ul>
              </div>
              <div>
                <h3 className="font-semibold text-[#222B26]">2. Review &amp; Counter-Notice Procedure</h3>
                <p>Upon receiving a complete notice, KLADI will promptly review and, where appropriate, disable access to the disputed listing and notify the seller. A seller who believes material was removed in error may submit a counter-notice containing their contact details, the removed URL, a good-faith statement of mistake, and consent to jurisdiction.</p>
              </div>
              <div>
                <h3 className="font-semibold text-[#222B26]">3. Repeat-Infringer Policy</h3>
                <p>Accounts subject to repeated substantiated infringement notices may have listings restricted or seller privileges permanently suspended. Formal US Copyright Office DMCA designated-agent registration should be completed before scaling into US-market user-generated uploads.</p>
              </div>
            </div>
          </>
        )}

        {activeTab === 'business' && (
          <>
            <div className="space-y-2">
              <h2 className="font-display text-3xl text-[#2B3830]">Business Details &amp; Security Disclosure</h2>
              <p className="text-xs text-[#4A534E]">Verified legal identity, vulnerability disclosure &amp; transparent App vs. Hosting checklist</p>
            </div>
            <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
              <div className="bg-white/80 border border-[#DDD8CB] rounded-lg p-4 space-y-1.5 text-xs">
                <p className="uppercase tracking-[0.14em] text-[#3A4B41] font-semibold">Operating Entity</p>
                <p><strong>Legal Name:</strong> {business.legalName}</p>
                <p><strong>Address:</strong> {business.address}</p>
                <p><strong>Contact &amp; DPO Email:</strong> {business.email}</p>
                <p><strong>Registration No.:</strong> {business.registrationNumber}</p>
                <p>
                  <strong>Security Disclosure:</strong>{' '}
                  <a href="/.well-known/security.txt" className="underline text-[#3A4B41] hover:text-[#2B3830]">
                    /.well-known/security.txt
                  </a>
                </p>
                <p className="text-[#4A534E] pt-1">No unsupported performance claims or fake reviews are published. Sample catalogue listings are transparently labelled.</p>
              </div>
              <div className="bg-white/80 border border-[#DDD8CB] rounded-lg p-4 space-y-2 text-xs">
                <p className="uppercase tracking-[0.14em] text-[#3A4B41] font-semibold">Active in This Application</p>
                <ul className="space-y-1.5">
                  <li className="flex items-start gap-2"><CheckCircle2 className="w-3.5 h-3.5 text-[#3A4B41] shrink-0 mt-0.5" /> <span>2-year HTTPS HSTS preload header (<code>max-age=63072000</code>), CSP, <code>nosniff</code>, Referrer &amp; Permissions policies</span></li>
                  <li className="flex items-start gap-2"><CheckCircle2 className="w-3.5 h-3.5 text-[#3A4B41] shrink-0 mt-0.5" /> <span>CSRF Origin guard on cookie-authenticated state-changing API requests</span></li>
                  <li className="flex items-start gap-2"><CheckCircle2 className="w-3.5 h-3.5 text-[#3A4B41] shrink-0 mt-0.5" /> <span>PCI-DSS payment offloading (no card/CVV/PIN stored) &amp; webhook signature verification</span></li>
                  <li className="flex items-start gap-2"><CheckCircle2 className="w-3.5 h-3.5 text-[#3A4B41] shrink-0 mt-0.5" /> <span>scrypt password hashing, authenticator-app MFA with recovery codes, lockouts &amp; RBAC</span></li>
                  <li className="flex items-start gap-2"><CheckCircle2 className="w-3.5 h-3.5 text-[#3A4B41] shrink-0 mt-0.5" /> <span>AES-256-GCM PII encryption helper, SSRF guards, upload magic-byte checks &amp; audit logging</span></li>
                  <li className="flex items-start gap-2"><CheckCircle2 className="w-3.5 h-3.5 text-[#3A4B41] shrink-0 mt-0.5" /> <span>RFC 9116 <code>security.txt</code>, safe error handling (no stack leaks) &amp; Turnstile bot hook ({status?.turnstileConfigured ? 'Active' : 'Ready for key'})</span></li>
                </ul>
              </div>
            </div>

            <div className="bg-[#EFECE3]/80 border border-[#DDD8CB] rounded-lg p-4 space-y-2.5 text-xs">
              <div className="flex items-center gap-2 text-[#2B3830] font-semibold uppercase tracking-[0.12em]">
                <Clock className="w-3.5 h-3.5 text-[#3A4B41]" aria-hidden="true" />
                <span>Required at Custom-Domain Hosting &amp; Legal Counsel Layer</span>
              </div>
              <p className="text-[#4A534E]">
                The items below require edge infrastructure, hosting-account settings, or formal legal filings and cannot be completed purely inside web application code:
              </p>
              <ul className="grid grid-cols-1 md:grid-cols-2 gap-x-6 gap-y-1.5 text-[#2D3631]">
                <li>• TLS 1.3 minimum edge cipher config &amp; automated ACME certificates</li>
                <li>• Edge WAF / DDoS mitigation CDN &amp; origin server IP cloaking</li>
                <li>• DNSSEC signing &amp; DNS CAA records for allowed issuers</li>
                <li>• Server OS patching, SSH key-only access &amp; least-privilege firewalls</li>
                <li>• Standalone custom-domain <code>X-Frame-Options: DENY</code> / <code>SameSite=Strict</code> (omitted in embedded preview so iframe rendering stays functional)</li>
                <li>• Encrypted 3-2-1-1-0 immutable backups &amp; external SIEM log streaming</li>
                <li>• Signed vendor DPAs, annual pentest &amp; CI SBOM/dependency audits</li>
                <li>• Formal DMCA agent filing &amp; Cyber Liability / E&amp;O insurance policy</li>
              </ul>
            </div>
          </>
        )}

        {activeTab === 'unsubscribe' && (
          <>
            <div className="space-y-2">
              <h2 className="font-display text-3xl text-[#2B3830]">Unsubscribe from Marketing Emails</h2>
              <p className="text-xs text-[#4A534E]">Essential order receipts and security alerts remain enabled for active transactions.</p>
            </div>
            {unsubState === 'done' ? (
              <div className="p-4 rounded-lg bg-[#E9EFEA] border border-[#3A4B41]/30 text-[#2B3830] text-sm flex items-center gap-2">
                <CheckCircle2 className="w-4 h-4 text-[#3A4B41]" />
                {unsubMessage || 'You have been unsubscribed from marketing emails.'}
              </div>
            ) : (
              <div className="space-y-3 max-w-md">
                <label className="block text-xs font-medium text-[#222B26]" htmlFor="unsub-token">
                  Unsubscribe token (leave blank if you are signed in)
                </label>
                <input
                  id="unsub-token"
                  type="text"
                  value={unsubToken}
                  onChange={(e) => setUnsubToken(e.target.value)}
                  placeholder="Optional token from email link"
                  className="w-full px-3 py-2 text-xs border border-[#DDD8CB] rounded-md bg-white"
                />
                {unsubState === 'error' && (
                  <p className="text-xs text-[#7D2929]">{unsubMessage}</p>
                )}
                <button
                  type="button"
                  onClick={handleManualUnsubscribe}
                  disabled={unsubState === 'loading'}
                  className="px-4 py-2 text-xs font-medium rounded-md bg-[#3A4B41] text-[#F7F5EF] hover:bg-[#2B3830] disabled:opacity-60"
                >
                  {unsubState === 'loading' ? 'Updating...' : 'Unsubscribe from Marketing Emails'}
                </button>
              </div>
            )}
          </>
        )}
      </section>
    </div>
  );
}
