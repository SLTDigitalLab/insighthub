const ACTION_INSTRUCTIONS = {
  research: companyName => `Research "${companyName}" using current public information. Return a structured company intelligence report and do not invent missing facts.`,
  meeting: companyName => `Prepare a tailored executive B2B sales meeting brief for "${companyName}". Include business context, likely needs, discussion points, relevant SLT-Mobitel solutions, and suggested next steps.`,
  product: companyName => `Recommend relevant SLT-Mobitel products and solutions for "${companyName}". Explain why each recommendation fits the supplied business profile and prioritize the strongest matches.`
};

const PROFILE_FIELDS = [
  ['Industry', 'Industry'],
  ['Company size', 'Size'],
  ['Location', 'Location'],
  ['Customer rating', 'Customer Rating'],
  ['Website', 'Website'],
  ['Business overview', 'Reason'],
  ['Existing product recommendations', 'Recommended Mobitel Products']
];

export const buildBusinessActionPrompt = (action, business = {}) => {
  const buildInstructions = ACTION_INSTRUCTIONS[action];
  if (!buildInstructions) {
    throw new Error(`Unsupported business action: ${action}`);
  }

  const companyName = String(business['Company Name'] || '').trim() || 'the selected company';
  const context = PROFILE_FIELDS
    .map(([label, field]) => {
      const value = business[field];
      const formattedValue = Array.isArray(value) ? value.join(', ') : String(value || '').trim();
      return formattedValue && !/^n\/a$/i.test(formattedValue) ? `${label}: ${formattedValue}` : null;
    })
    .filter(Boolean);

  return [
    buildInstructions(companyName),
    context.length > 0 ? `Known business profile:\n${context.join('\n')}\nUse this as context and verify current facts where possible.` : ''
  ].filter(Boolean).join('\n\n');
};
