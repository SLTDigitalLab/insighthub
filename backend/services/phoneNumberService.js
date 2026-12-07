function formatSingleSriLankanPhoneNumber(value) {
  const rawValue = String(value || '').trim();
  if (!rawValue) return rawValue;

  let digits = rawValue.replace(/\D/g, '');
  if (digits.startsWith('0094')) {
    digits = digits.slice(4);
  } else if (digits.startsWith('94') && digits.length >= 11) {
    digits = digits.slice(2);
  }

  if (digits.length === 10 && digits.startsWith('0')) {
    digits = digits.slice(1);
  }

  if (!/^[1-9]\d{8}$/.test(digits)) return rawValue;

  return `+94 ${digits.slice(0, 2)} ${digits.slice(2, 5)} ${digits.slice(5)}`;
}

function formatSriLankanPhoneNumber(value) {
  if (Array.isArray(value)) {
    return value.map(formatSriLankanPhoneNumber).filter(Boolean).join(', ');
  }

  const rawValue = String(value || '').trim();
  if (/^(?:n\/?a|not available|none|null|unknown)$/i.test(rawValue)) return rawValue;

  return rawValue
    .split(/[,;\n|/]+/)
    .map(formatSingleSriLankanPhoneNumber)
    .filter(Boolean)
    .join(', ');
}

function normalizeLeadContactNumbers(results) {
  return results.map(result => {
    if (!result || typeof result !== 'object' || Array.isArray(result)) return result;

    return {
      ...result,
      'Contact Number': formatSriLankanPhoneNumber(result['Contact Number'])
    };
  });
}

module.exports = { formatSriLankanPhoneNumber, normalizeLeadContactNumbers };
