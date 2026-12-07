export const SUPPORTED_CATEGORIES = new Set([
  'real-estate',
  'lawyers-relocation',
  'car-rental-mobility',
  'medical-dental',
  'it-business-services',
  'renovation-construction',
  'hair-salons-barbershops',
]);

export const SUPPORTED_CITIES = new Set(['Limassol', 'Nicosia', 'Larnaca', 'Paphos', 'Island-wide']);

const URL_PATTERN = /(?:https?:\/\/|www\.|\b[a-z0-9-]+\.(?:com|net|org|io|cy|eu|ru|gr|co|ai|biz|info)\b)/i;
const CYPRUS_PREFIX_RE = /^(?:22|23|24|25|26|70|77|80|94|95|96|97|99)\d{6}$/;
const LISTING_ID_RE = /^[a-z0-9][a-z0-9-]{1,99}$/i;

const CATEGORY_KEYWORDS = {
  'real-estate': ['real estate', 'realtor', 'property', 'apartment', 'villa', 'brokerage', 'title deed', 'недвиж', 'риелтор', 'аренда квартир', 'ακίνητα', 'μεσιτ'],
  'lawyers-relocation': ['lawyer', 'advocate', 'law firm', 'legal', 'non-dom', 'pink slip', 'immigration', 'visas', 'tax advisory', 'юрист', 'адвокат', 'внж', 'пмж', 'налог', 'δικηγόρ', 'νομικ'],
  'car-rental-mobility': ['car rental', 'rent a car', 'car hire', 'airport transfer', 'shuttle', 'taxi', 'chauffeur', 'прокат авто', 'аренда авто', 'трансфер', 'шаттл', 'ενοικίαση αυτοκ'],
  'medical-dental': ['clinic', 'hospital', 'doctor', 'dental', 'dentist', 'implant', 'orthodont', 'gesy', 'клиник', 'врач', 'стоматолог', 'госпитал', 'ιατρ', 'οδοντ', 'κλινικ'],
  'it-business-services': ['software', 'saas', 'fintech', 'cybersecurity', 'audit', 'accounting', 'icpac', 'bookkeeping', 'ip box', 'разработк', 'бухгалтер', 'аудит', 'πληροφορικ', 'λογιστικ'],
  'renovation-construction': ['renovation', 'construction', 'contractor', 'interior design', 'architect', 'solar', 'photovoltaic', 'etek', 'hvac', 'ремонт', 'строитель', 'дизайн интерьер', 'солнечн', 'ανακαίν', 'κατασκευ'],
  'hair-salons-barbershops': ['hairdresser', 'hair salon', 'barber', 'barbershop', 'haircut', 'fade', 'beard', 'κομμωτήριο', 'κουρείο', 'парикмахер', 'барбершоп', 'стрижк'],
};

export function containsUrl(value) {
  return URL_PATTERN.test(String(value || ''));
}

export function normalizeCyprusPhone(raw) {
  const digits = String(raw || '').replace(/\D/g, '');
  let local = '';
  if (digits.startsWith('00357') && digits.length === 13) {
    local = digits.slice(5);
  } else if (digits.startsWith('357') && digits.length === 11) {
    local = digits.slice(3);
  } else if (digits.length === 8) {
    local = digits;
  } else {
    return null;
  }
  if (!CYPRUS_PREFIX_RE.test(local)) {
    return null;
  }
  return `+357 ${local.slice(0, 2)} ${local.slice(2)}`;
}

export function normalizeWebsiteUrl(raw) {
  const trimmed = String(raw || '').trim();
  if (!trimmed) return { value: '', cleaned: false };
  const withProto = /^https?:\/\//i.test(trimmed) ? trimmed : `https://${trimmed}`;
  let parsed;
  try {
    parsed = new URL(withProto);
  } catch {
    return { error: 'Website must be a valid URL (e.g. example.com.cy or https://example.com.cy)' };
  }
  if (!['http:', 'https:'].includes(parsed.protocol)) {
    return { error: 'Website must use http:// or https://' };
  }
  const host = parsed.hostname.toLowerCase();
  if (!host.includes('.') || host === 'localhost' || /^\d+\.\d+\.\d+\.\d+$/.test(host)) {
    return { error: 'Website must use a public domain name' };
  }
  let cleaned = !/^https?:\/\//i.test(trimmed);
  for (const param of ['utm_source', 'utm_medium', 'utm_campaign', 'utm_term', 'utm_content', 'fbclid', 'gclid']) {
    if (parsed.searchParams.has(param)) {
      parsed.searchParams.delete(param);
      cleaned = true;
    }
  }
  return { value: parsed.toString().replace(/\/$/, ''), cleaned };
}

export function suggestCategoryFromText(currentCategory, name, description) {
  const haystack = `${name || ''} ${description || ''}`.toLowerCase();
  const scores = {};
  for (const [slug, words] of Object.entries(CATEGORY_KEYWORDS)) {
    let score = 0;
    for (const w of words) {
      if (haystack.includes(w)) score += 1;
    }
    scores[slug] = score;
  }
  const currentScore = scores[currentCategory] || 0;
  let bestSlug = currentCategory;
  let bestScore = currentScore;
  for (const [slug, score] of Object.entries(scores)) {
    if (score > bestScore) {
      bestSlug = slug;
      bestScore = score;
    }
  }
  if (bestSlug !== currentCategory && bestScore >= 2 && currentScore === 0) {
    return bestSlug;
  }
  return null;
}

export function validateAndNormalizeSubmission(body) {
  const errors = [];
  const fieldErrors = {};
  const autoNotes = [];

  function addError(field, message) {
    errors.push(message);
    if (field && !fieldErrors[field]) {
      fieldErrors[field] = message;
    }
  }

  const submissionType = String(body.submissionType || 'new').trim().toLowerCase() === 'correction' ? 'correction' : 'new';
  const isCorrection = submissionType === 'correction';
  const targetListingId = isCorrection ? String(body.targetListingId || '').trim() : '';

  if (isCorrection && !LISTING_ID_RE.test(targetListingId)) {
    addError('targetListingId', 'Valid existing listing ID is required for a correction request');
  }

  const sourceLang = String(body.sourceLang || 'en').trim().toLowerCase();
  if (!['en', 'el', 'ru'].includes(sourceLang)) {
    addError('sourceLang', 'Invalid language');
  }

  if (!isCorrection && body.cyprusConfirmed !== true && body.cyprusConfirmed !== 'true' && body.cyprusConfirmed !== 'on') {
    addError('cyprusConfirmed', 'Please confirm that your business actively operates in Cyprus');
  }

  const name = String(body.name || '').trim().replace(/\s+/g, ' ');
  if (name.length < 2 || name.length > 120) {
    addError('name', 'Business name must be 2–120 characters');
  } else if (containsUrl(name)) {
    addError('name', 'Business name must not contain a website URL');
  }

  let categorySlug = String(body.categorySlug || '').trim();
  if (!isCorrection) {
    if (!SUPPORTED_CATEGORIES.has(categorySlug)) {
      addError('categorySlug', 'Please select a valid category');
    }
  } else if (categorySlug && !SUPPORTED_CATEGORIES.has(categorySlug)) {
    categorySlug = 'real-estate';
  } else if (!categorySlug) {
    categorySlug = 'real-estate';
  }

  const rawCity = String(body.city || '').trim();
  const rawCustomCity = String(body.customCity || '').trim().replace(/\s+/g, ' ');
  let finalCity = rawCity;
  if (rawCity === '__other__') {
    if (rawCustomCity.length < 2 || rawCustomCity.length > 60) {
      addError('customCity', 'Please enter a city or town name (2–60 characters)');
    } else if (containsUrl(rawCustomCity)) {
      addError('customCity', 'City name must not contain a URL');
    } else {
      finalCity = rawCustomCity;
      autoNotes.push(`Город вне стандартного списка: ${finalCity}`);
    }
  } else if (!SUPPORTED_CITIES.has(rawCity)) {
    if (rawCity.length >= 2 && rawCity.length <= 60 && !containsUrl(rawCity)) {
      finalCity = rawCity;
      autoNotes.push(`Город вне стандартного списка: ${finalCity}`);
    } else if (!isCorrection) {
      addError('city', 'Please select a city or choose Other city');
    } else {
      finalCity = 'Limassol';
    }
  }

  const rawPhone = String(body.phone || '').trim();
  const phoneDigits = rawPhone.replace(/\D/g, '');
  let finalPhone = '';
  if (rawPhone) {
    const normalizedCyprusPhone = normalizeCyprusPhone(rawPhone);
    if (normalizedCyprusPhone) {
      finalPhone = normalizedCyprusPhone;
      if (normalizedCyprusPhone !== rawPhone) {
        autoNotes.push(`Телефон нормализован: ${normalizedCyprusPhone}`);
      }
    } else if (phoneDigits.length >= 8 && phoneDigits.length <= 15) {
      finalPhone = rawPhone.startsWith('+') ? rawPhone : `+${phoneDigits}`;
      autoNotes.push(`Международный телефон: ${finalPhone}`);
    } else {
      addError('phone', 'Enter a valid phone number (8–15 digits, e.g. +357 25 000000)');
    }
  } else if (!isCorrection) {
    addError('phone', 'Valid phone number (8–15 digits, e.g. +357 25 000000) is required');
  }

  let normalizedWhatsapp = '';
  if (body.whatsapp && String(body.whatsapp).trim()) {
    const rawWa = String(body.whatsapp).trim();
    const waDigits = rawWa.replace(/\D/g, '');
    const waCyprus = normalizeCyprusPhone(rawWa);
    if (waCyprus) {
      normalizedWhatsapp = waCyprus;
      if (waCyprus !== rawWa) {
        autoNotes.push(`WhatsApp нормализован: ${waCyprus}`);
      }
    } else if (waDigits.length >= 8 && waDigits.length <= 15) {
      normalizedWhatsapp = rawWa.startsWith('+') ? rawWa : `+${waDigits}`;
    } else {
      addError('whatsapp', 'WhatsApp number must contain 8–15 digits');
    }
  }

  const webRes = normalizeWebsiteUrl(body.website);
  if (webRes.error) {
    addError('website', webRes.error);
  } else if (webRes.cleaned && webRes.value) {
    autoNotes.push(`URL сайта очищен: ${webRes.value}`);
  }

  const description = String(body.description || '').trim().replace(/\s+/g, ' ');
  const wordCount = description.split(/\s+/).filter(Boolean).length;
  if (description.length < 10 || description.length > 600) {
    addError(
      'description',
      isCorrection
        ? 'Please describe the requested correction (10–600 characters)'
        : 'Description must be 10–600 characters'
    );
  } else if (!isCorrection && containsUrl(description)) {
    addError('description', 'Please remove links from the description and place your URL in the Website field');
  } else if (wordCount < 3 || /(.)\1{5,}/.test(description)) {
    addError(
      'description',
      isCorrection
        ? 'Please clearly describe what should be updated (at least 3 words)'
        : 'Please write a clear description of your services (at least 3 words)'
    );
  }

  const email = String(body.applicantEmail || '').trim();
  if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email) || email.length > 160) {
    addError('applicantEmail', 'Valid contact email is required');
  }

  const address = String(body.address || '').trim().replace(/\s+/g, ' ');
  if (address.length > 160) {
    addError('address', 'Address must be 160 characters or fewer');
  } else if (address && containsUrl(address)) {
    addError('address', 'Physical address must not contain URLs');
  }

  const suggestedCategory =
    !isCorrection && SUPPORTED_CATEGORIES.has(categorySlug)
      ? suggestCategoryFromText(categorySlug, name, description)
      : null;
  if (suggestedCategory) {
    autoNotes.push(`Возможная категория по описанию: ${suggestedCategory} (выбрана: ${categorySlug})`);
  }

  return {
    errors,
    fieldErrors,
    autoNotes,
    suggestedCategory,
    normalized: {
      submissionType,
      targetListingId,
      sourceLang,
      name,
      categorySlug,
      city: finalCity,
      phone: finalPhone,
      whatsapp: normalizedWhatsapp,
      website: webRes.value || '',
      address,
      description,
      applicantEmail: email,
      cyprusConfirmed: !isCorrection ? true : Boolean(body.cyprusConfirmed),
    },
  };
}
