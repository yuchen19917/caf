import type { CAFTemplate } from '../types';
import seedFile from '../../data/template_data.json';
import postpaidTemplate from '../../data/individual_postpaid_template.json';
import postpaidAgreement from '../../data/individual_postpaid_agreement.json';
import { buildPccareCafTermsHtml } from './pccareCafBlueprint';
import { templateApi } from './api';

const STORAGE_KEY = 'caf_templates_store_v4';
const PREVIOUS_STORAGE_KEY = 'caf_templates_store_v3';
const LEGACY_STORAGE_KEY = 'caf_templates_store_v2';

/** Stored in JSON for the full-page CAF row; expanded at load time with bundled logo URL. */
export const PCCARE_TERMS_SENTINEL = '__BUILD_PCCARE_CAF__';

const logoUrl = new URL('../assets/logo.svg', import.meta.url).href;

const PREPAID_AGREEMENT_MARKER = 'Prepaid service agreement';
const PREPAID_AGREEMENT_APPENDIX = `<p>{{pageBreak}}</p><div style="font-family:system-ui,-apple-system,sans-serif;color:#0f172a;font-size:12px;line-height:1.55;">
  <h1 style="font-size:20px;margin:0 0 6px;">Prepaid service agreement</h1>
  <p style="color:#64748b;margin:0 0 18px;">AsiaInfo · Individual prepaid SIM registration</p>
  <p>The subscriber should review the selected prepaid plan, applicable tariff, validity period, service restrictions and privacy terms before signing. The accepted application and recharge record identify the service purchased.</p>
  <h2>1. Activation and service</h2><p>AsiaInfo processes activation after identity verification and acceptance of the application. The assigned mobile number is recorded at activation. Voice, messaging and data availability depend on coverage, device compatibility and the selected plan.</p>
  <h2>2. Recharge, balance and validity</h2><p>Service is paid for in advance. A recharge adds the amount shown in the transaction record, subject to the published tariff and any applicable taxes. Plan allowances and promotional balances have the validity period stated at purchase. Usage outside an allowance is charged at the applicable prepaid rate when sufficient balance is available. The subscriber can check balance and validity through the published self-service channels.</p>
  <h2>3. Usage and service limitations</h2><p>Service may pause when balance or plan allowance is exhausted, a validity period ends, the SIM is reported lost, or suspected misuse or security risks require action. The subscriber may recharge or request restoration through customer support. Network speed and availability may vary with location, congestion, maintenance and device capability.</p>
  <h2>4. Subscriber responsibilities</h2><p>The subscriber provides accurate identity and contact details, safeguards the SIM and account, reports loss or suspected unauthorized use promptly, and uses the service lawfully. Changes to registration details require an authorized request and may require renewed identity verification.</p>
  <h2>5. Support, complaints and records</h2><p>AsiaInfo provides support for activation, recharge, balance and service faults through its published channels. A customer may request a transaction record or raise a charge dispute. Registration and transaction records are used to administer service and meet applicable recordkeeping obligations. Access is limited to authorized personnel and permitted recipients.</p>
  <h2>6. Privacy and customer choices</h2><p>The subscriber may ask how account data is used, request correction of inaccurate information and state a separate preference for marketing communications. Marketing consent is optional and does not affect the basic service request.</p>
  <h2>7. Acceptance</h2><p>I, {{fullName}}, holder of {{idType}} {{idNumber}}, confirm that I have reviewed the selected prepaid service, tariff and terms above.</p><p>Marketing communications: ☐ Agree &nbsp;&nbsp; ☐ Decline</p><p>Subscriber signature ____________________ &nbsp;&nbsp; Date {{submissionDate}}</p>
</div>`;

type SeedFileShape = { templates: CAFTemplate[] };

export function hydrateTerms(t: CAFTemplate): CAFTemplate {
  const updateBrand = (value: string) => value.replace(/\bATOMA\b/g, 'AsiaInfo');
  const legacyGenerated = t.fields?.length === 2 && t.fields[0]?.id === 'f1' && t.fields[1]?.id === 'f2';
  return {
    ...t,
    version: t.version || '1.0',
    lifecycle: t.lifecycle || (t.isActive ? 'active' : 'draft'),
    fields: legacyGenerated ? [
      { ...t.fields[0], id: 'fullName' },
      { ...t.fields[1], id: 'idNumber' },
    ] : t.fields,
    name: updateBrand(t.name),
    description: updateBrand(t.description ?? ''),
    termsAndConditions: t.termsAndConditions === PCCARE_TERMS_SENTINEL
      ? buildPccareCafTermsHtml(logoUrl)
      : t.termsAndConditions && (t.id === 'TPL-IND-PRE-001' && !t.termsAndConditions.includes(PREPAID_AGREEMENT_MARKER)
        ? updateBrand(t.termsAndConditions) + PREPAID_AGREEMENT_APPENDIX
        : updateBrand(t.termsAndConditions)),
  };
}

export async function syncTemplates(): Promise<CAFTemplate[]> {
  const local = loadTemplates();
  const remote = (await templateApi.getAll()).templates.map(hydrateTerms);
  const remoteIds = new Set(remote.map(template => template.id));
  const seedIds = new Set(getSeedTemplates().map(template => template.id));
  const missingCustom = local.filter(template => !remoteIds.has(template.id) && !seedIds.has(template.id));
  const created = await Promise.all(missingCustom.map(template => templateApi.create(template)));
  const bundled = getSeedTemplates().filter(template => !remoteIds.has(template.id));
  const merged = [...created.map(hydrateTerms), ...remote, ...bundled];
  saveTemplates(merged);
  return merged;
}

/** Normalized seed from `data/template_data.json` (full-page CAF blueprint expanded). */
export function getSeedTemplates(): CAFTemplate[] {
  const { templates } = seedFile as SeedFileShape;
  return [...(Array.isArray(templates) ? templates : []), postpaidTemplate as CAFTemplate, postpaidAgreement as CAFTemplate].map(hydrateTerms);
}

export function loadTemplates(): CAFTemplate[] {
  if (typeof window === 'undefined') return getSeedTemplates();
  try {
    const raw = localStorage.getItem(STORAGE_KEY);
    const previous = raw ? null : localStorage.getItem(PREVIOUS_STORAGE_KEY);
    const saved = raw ?? previous ?? localStorage.getItem(LEGACY_STORAGE_KEY);
    if (saved) {
      const parsed = JSON.parse(saved) as CAFTemplate[];
      if (Array.isArray(parsed)) {
        const templates = parsed.map(hydrateTerms);
        if (!raw) {
          if (!previous && !templates.some(template => template.id === postpaidTemplate.id)) {
            templates.push(postpaidTemplate as CAFTemplate);
          }
          if (!templates.some(template => template.id === postpaidAgreement.id)) {
            templates.push(postpaidAgreement as CAFTemplate);
          }
          saveTemplates(templates);
        }
        return templates;
      }
    }
  } catch {
    /* ignore corrupt storage */
  }
  const seed = getSeedTemplates();
  saveTemplates(seed);
  return seed;
}

export function saveTemplates(templates: CAFTemplate[]): void {
  if (typeof window === 'undefined') return;
  try {
    localStorage.setItem(STORAGE_KEY, JSON.stringify(templates));
  } catch {
    /* quota / private mode */
  }
}

/** Replace persisted list with seed file contents (e.g. dev reset). */
export function resetTemplatesToSeed(): CAFTemplate[] {
  const seed = getSeedTemplates();
  saveTemplates(seed);
  return seed;
}
