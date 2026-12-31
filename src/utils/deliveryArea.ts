import type { DeliveryArea } from '../types';
import { BANGLADESH_DISTRICTS } from '../components/common/DistrictSelect';

function normalizeLocationText(val: string): string {
  return (val || '')
    .trim()
    .toLowerCase()
    .replace(/\u09df/g, '\u09af\u09bc') // য় -> য + ়
    .replace(/\u09dc/g, '\u09a1\u09bc') // ড় -> ড + ়
    .replace(/\u09dd/g, '\u09a2\u09bc') // ঢ় -> ঢ + ়
    .replace(/['’`]/g, '')
    .replace(/[-_,./()]+/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
}

function escapeRegExp(str: string): string {
  return str.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
}

function containsToken(haystack: string, rawToken: string): boolean {
  const token = normalizeLocationText(rawToken);
  if (!haystack || !token) return false;
  // Pure ASCII tokens use word boundaries so short aliases like "ctg" or "raj" never match inside unrelated words
  if (/^[a-z0-9 ]+$/.test(token)) {
    const re = new RegExp(`(^|\\s)${escapeRegExp(token)}(\\s|$)`, 'i');
    return re.test(haystack);
  }
  // Bangla tokens: allow trailing punctuation/space/suffixes safely while checking word boundary at start
  const re = new RegExp(`(^|\\s)${escapeRegExp(token)}`, 'u');
  return re.test(haystack);
}

function containsAny(haystack: string, tokens: readonly string[]): boolean {
  if (!haystack) return false;
  return tokens.some((t) => containsToken(haystack, t));
}

const DHAKA_DISTRICT_TOKENS: readonly string[] = [
  'dhaka',
  'dhk',
  'daka',
  'ঢাকা',
];

// All 63 districts outside Dhaka (EN, BN, and common spelling aliases)
const OUTSIDE_DISTRICT_TOKENS: readonly string[] = BANGLADESH_DISTRICTS.filter(
  (d) => d.en !== 'Dhaka'
).flatMap((d) => [d.en, d.bn, ...(d.aliases || [])]);

// Sub-urban / outer upazilas inside Dhaka district & immediate neighboring towns
// that Bangladesh couriers charge at the Outside Dhaka rate.
const OUTSIDE_DHAKA_SUBURB_TOKENS: readonly string[] = [
  // Dhaka district outer upazilas
  'savar',
  'sabar',
  'সাভার',
  'ashulia',
  'asulia',
  'আশুলিয়া',
  'আশুলিয়া',
  'ziranibazar',
  'zirani',
  'জিরানী',
  'জিরানি',
  'hemayetpur',
  'hemaetpur',
  'হেমায়েতপুর',
  'হেমায়েতপুর',
  'aminbazar',
  'amin bazar',
  'আমিনবাজার',
  'আমিন বাজার',
  'birulia',
  'বিরুলিয়া',
  'বিরুলিয়া',
  'dhamrai',
  'damrai',
  'ধামরাই',
  'keraniganj',
  'keranigonj',
  'কেরানীগঞ্জ',
  'কেরানিগঞ্জ',
  'zinzira',
  'jinjira',
  'জিঞ্জিরা',
  'kalatia',
  'কলাতিয়া',
  'কলাতিয়া',
  'dohar',
  'দোহার',
  'nawabganj',
  'nobabganj',
  'নবাবগঞ্জ',
  'নববগঞ্জ',
  // Neighboring outside-Dhaka cities/upazilas commonly typed under Dhaka
  'tongi',
  'টঙ্গী',
  'টঙ্গি',
  'gazipur',
  'gajipur',
  'গাজীপুর',
  'গাজিপুর',
  'joydebpur',
  'জয়দেবপুর',
  'জয়দেবপুর',
  'konabari',
  'কোনাবাড়ী',
  'কোনাবাড়ী',
  'kaliakair',
  'কালিয়াকৈর',
  'কালিয়াকৈর',
  'kaliganj',
  'কালীগঞ্জ',
  'কালিগঞ্জ',
  'sreepur',
  'শ্রীপুর',
  'kapasia',
  'কাপাসিয়া',
  'কাপাসিয়া',
  'board bazar',
  'boardbazar',
  'বোর্ড বাজার',
  'বোর্ডবাজার',
  'narayanganj',
  'narayangonj',
  'নারায়ণগঞ্জ',
  'নারায়ণগঞ্জ',
  'narayonganj',
  'rupganj',
  'rupgonj',
  'রূপগঞ্জ',
  'রুপগঞ্জ',
  'siddhirganj',
  'siddhirgonj',
  'সিদ্ধিরগঞ্জ',
  'fatullah',
  'fatulla',
  'ফতুল্লা',
  'sonargaon',
  'সোনারগাঁ',
  'সোনারগাঁও',
  'araihazar',
  'আড়াইহাজার',
  'আড়াইহাজার',
  'bhulta',
  'ভুলতা',
  'gausia',
  'গাউছিয়া',
  'গাউছিয়া',
  'kanchpur',
  'কাঁচপুর',
  'signboard',
  'সাইনবোর্ড',
  'chasara',
  'chashara',
  'চাষাড়া',
  'চাষাড়া',
  'jalkuri',
  'জালকুড়ি',
  'জালকুড়ি',
  'shimrail',
  'শিমরাইল',
  'panchabati',
  'পঞ্চবটি',
  'bandar',
  'বন্দর',
  'pubail',
  'পুবাইল',
  'kashimpur',
  'কাশিমপুর',
  'mavna',
  'mawna',
  'মাওনা',
  'mawba',
  'chandora',
  'চন্দ্রা',
];

// Dhaka Metro / City Corporation thanas and well-known Dhaka city areas
// (intentionally excludes ambiguous names like "kotwali" or "sadar")
const DHAKA_METRO_THANA_TOKENS: readonly string[] = [
  'adabor',
  'আদাবর',
  'aftabnagar',
  'আফতাবনগর',
  'agargaon',
  'আগারগাঁও',
  'azimpur',
  'আজিমপুর',
  'badda',
  'বাড্ডা',
  'baily road',
  'বেইলি রোড',
  'banani',
  'বনানী',
  'বনানি',
  'banasree',
  'বনশ্রী',
  'banglamotor',
  'বাংলামোটর',
  'bangshal',
  'bongshal',
  'বংশাল',
  'baridhara',
  'বারিধারা',
  'bashabo',
  'বাসাবো',
  'bashundhara',
  'বসুন্ধরা',
  'bhashantek',
  'bhasantek',
  'ভাষানটেক',
  'cantonment',
  'ক্যান্টনমেন্ট',
  'chawkbazar',
  'chokbazar',
  'চকবাজার',
  'dakshinkhan',
  'dakkhinkhan',
  'দক্ষিণখান',
  'darus salam',
  'darussalam',
  'দারুস সালাম',
  'দারুসসালাম',
  'demra',
  'ডেমরা',
  'dhanmondi',
  'ধানমন্ডি',
  'ধানমণ্ডি',
  'eskaton',
  'ইস্কাটন',
  'farmgate',
  'ফার্মগেট',
  'gabtoli',
  'গাবতলী',
  'গাবতলি',
  'gandaria',
  'gendaria',
  'গেন্ডারিয়া',
  'গেন্ডারিয়া',
  'gopibagh',
  'গোপীবাগ',
  'green road',
  'গ্রিন রোড',
  'gulistan',
  'গুলিস্তান',
  'gulshan',
  'গুলশান',
  'hatirjheel',
  'হাতিরঝিল',
  'hatirpool',
  'হাতিরপুল',
  'hazaribagh',
  'hazaribag',
  'হাজারীবাগ',
  'হাজারিবাগ',
  'ibrahimpur',
  'ইব্রাহিমপুর',
  'jatrabari',
  'যাত্রাবাড়ী',
  'যাত্রাবাড়ী',
  'যাত্রাবারি',
  'kadamtali',
  'kodomtoli',
  'কদমতলী',
  'কদমতলি',
  'kafrul',
  'কাফরুল',
  'kakrail',
  'কাকরাইল',
  'kalabagan',
  'কলাবাগান',
  'kallyanpur',
  'কল্যাণপুর',
  'kamrangirchar',
  'কামরাঙ্গীরচর',
  'কামরাঙ্গিরচর',
  'karwan bazar',
  'kawran bazar',
  'কারওয়ান বাজার',
  'কারওয়ান বাজার',
  'kazipara',
  'কাজীপাড়া',
  'কাজিপাড়া',
  'khilgaon',
  'খিলগাঁও',
  'khilkhet',
  'খিলক্ষেত',
  'kuril',
  'কুড়িল',
  'কুড়িল',
  'lalbagh',
  'lalbag',
  'লালবাগ',
  'lalmatia',
  'লালমাটিয়া',
  'লালমাটিয়া',
  'malibagh',
  'মালিবাগ',
  'mirpur',
  'মিরপুর',
  'moghbazar',
  'mogbazar',
  'মগবাজার',
  'mohakhali',
  'মহাখালী',
  'মহাখালি',
  'mohammadpur',
  'মোহাম্মদপুর',
  'motijheel',
  'মতিঝিল',
  'mugda',
  'মুগদা',
  'nakhalpara',
  'নাখালপাড়া',
  'নাখালপাড়া',
  'nawabpur',
  'নবাবপুর',
  'new market',
  'নিউ মার্কেট',
  'নিউমার্কেট',
  'niketon',
  'নিকেতন',
  'nikunja',
  'নিকুঞ্জ',
  'nilkhet',
  'নীলক্ষেত',
  'old dhaka',
  'পুরান ঢাকা',
  'pallabi',
  'পল্লবী',
  'পল্লবি',
  'paltan',
  'পল্টন',
  'panthapath',
  'পান্থপথ',
  'ramna',
  'রমনা',
  'rampura',
  'রামপুরা',
  'rupnagar',
  'রূপনগর',
  'sabujbagh',
  'sabujbag',
  'সবুজবাগ',
  'science lab',
  'সায়েন্স ল্যাব',
  'সায়েন্স ল্যাব',
  'segunbagicha',
  'সেগুনবাগিচা',
  'shah ali',
  'শাহ আলী',
  'শাহআলী',
  'shahbag',
  'shahbagh',
  'শাহবাগ',
  'shahjahanpur',
  'শাহজাহানপুর',
  'shajahanpur',
  'shantinagar',
  'শান্তিনগর',
  'shampur',
  'shyampur',
  'শ্যামপুর',
  'shewrapara',
  'শেওড়াপাড়া',
  'শেওড়াপাড়া',
  'sher e bangla nagar',
  'shere bangla nagar',
  'শেরেবাংলা নগর',
  'শেরে বাংলা নগর',
  'siddheswari',
  'সিদ্ধেশ্বরী',
  'sutrapur',
  'সূত্রাপুর',
  'suprapur',
  'tejgaon',
  'তেজগাঁও',
  'tikatuli',
  'টিকাটুলী',
  'turag',
  'তুরাগ',
  'uttara',
  'উত্তরা',
  'uttarkhan',
  'উত্তরখান',
  'vatara',
  'ভাটারা',
  'wari',
  'ওয়ারী',
  'ওয়ারী',
  'ওযারি',
  'west rajabazar',
  'dhaka metro',
  'ঢাকা মেট্রো',
  'dhaka city',
  'ঢাকা সিটি',
];

/**
 * Checks whether a single district field string explicitly names Dhaka vs another district.
 */
function classifyDistrictField(districtRaw: string): DeliveryArea | null {
  const d = normalizeLocationText(districtRaw);
  if (!d) return null;

  // Check outside districts first (so e.g. "Dhaka" inside nothing weird ever wins;
  // also DistrictSelect formats like "গাজীপুর (Gazipur)" or "ঢাকা (Dhaka)")
  if (containsAny(d, OUTSIDE_DISTRICT_TOKENS)) {
    return 'outside';
  }
  if (containsAny(d, DHAKA_DISTRICT_TOKENS)) {
    return 'dhaka';
  }
  return null;
}

/**
 * Detects 'dhaka' (Inside Dhaka) or 'outside' (Outside Dhaka) from structured form fields.
 * Returns null if there isn't enough recognized information yet.
 */
export function detectDeliveryAreaFromLocation(input: {
  district?: string;
  thana?: string;
  address?: string;
}): DeliveryArea | null {
  const district = normalizeLocationText(input.district || '');
  const thana = normalizeLocationText(input.thana || '');
  const address = normalizeLocationText(input.address || '');

  const districtMatch = classifyDistrictField(district);

  if (districtMatch === 'outside') {
    return 'outside';
  }

  if (districtMatch === 'dhaka') {
    // Inside Dhaka district, outer upazilas (Savar, Dhamrai, Keraniganj, Ashulia, Dohar, Nawabganj, etc.)
    // and neighboring city suburbs typed under Dhaka count as Outside Dhaka.
    if (containsAny(thana, OUTSIDE_DHAKA_SUBURB_TOKENS)) {
      return 'outside';
    }
    if (!thana && containsAny(address, OUTSIDE_DHAKA_SUBURB_TOKENS)) {
      return 'outside';
    }
    return 'dhaka';
  }

  // District is blank or unrecognized — infer from thana/upazila
  if (thana) {
    if (containsAny(thana, OUTSIDE_DHAKA_SUBURB_TOKENS)) {
      return 'outside';
    }
    if (containsAny(thana, OUTSIDE_DISTRICT_TOKENS)) {
      return 'outside';
    }
    if (containsAny(thana, DHAKA_METRO_THANA_TOKENS)) {
      return 'dhaka';
    }
    if (containsAny(thana, DHAKA_DISTRICT_TOKENS)) {
      return 'dhaka';
    }
  }

  // Finally check free-text address if neither district nor thana matched
  if (address) {
    return detectDeliveryAreaFromText(address);
  }

  return null;
}

/**
 * Detects 'dhaka' or 'outside' from a single free-text address line (e.g. Admin Manual Order).
 * Checks outer Dhaka suburbs & all 63 other districts before matching Dhaka Metro / "Dhaka".
 */
export function detectDeliveryAreaFromText(text: string): DeliveryArea | null {
  const normalized = normalizeLocationText(text);
  if (!normalized) return null;

  if (containsAny(normalized, OUTSIDE_DHAKA_SUBURB_TOKENS)) {
    return 'outside';
  }
  if (containsAny(normalized, OUTSIDE_DISTRICT_TOKENS)) {
    return 'outside';
  }
  if (containsAny(normalized, DHAKA_METRO_THANA_TOKENS)) {
    return 'dhaka';
  }
  if (containsAny(normalized, DHAKA_DISTRICT_TOKENS)) {
    return 'dhaka';
  }
  return null;
}
