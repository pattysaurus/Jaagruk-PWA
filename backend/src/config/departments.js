/**
 * Department Mapping Configuration (Feature M)
 * Maps { category, locality } to the responsible civic authority.
 *
 * v1 Design: Deterministic rules based on the predefined LOCALITIES list.
 * In a production system, this would be a MongoDB collection managed by admins.
 */

const DEPARTMENT_MAP = {
  // Example: Potholes in South Delhi are PWD, in North Delhi are MCD
  // Use a '*' as a wildcard for "any locality"
  'potholes': {
    'South Delhi': 'PWD',
    'North Delhi': 'MCD',
    'Central Delhi': 'NDMC',
    '*': 'MCD',
  },
  'garbage': {
    'South Delhi': 'MCD',
    'North Delhi': 'MCD',
    'Central Delhi': 'NDMC',
    '*': 'MCD',
  },
  'streetlights': {
    'South Delhi': 'BSES Rajdhani',
    'North Delhi': 'Tata Power DDL',
    'Central Delhi': 'NDMC',
    '*': 'MCD',
  },
  'sewage': {
    'South Delhi': 'Delhi Jal Board',
    'North Delhi': 'Delhi Jal Board',
    'Central Delhi': 'DJB / NDMC',
    '*': 'Delhi Jal Board',
  },
  'generic': {
    '*': 'MCD',
  },
};

/**
 * Determine the responsible department based on category and locality.
 * @param {string} category - The issue category (e.g., 'potholes')
 * @param {string} locality - The user's locality
 * @returns {string} The department name
 */
export function getResponsibleDepartment(category, locality) {
  if (!category || !locality) return 'MCD'; // Fallback

  const catMap = DEPARTMENT_MAP[category.toLowerCase()] || DEPARTMENT_MAP['generic'];
  const dept = catMap[locality] || catMap['*'];

  return dept || 'MCD';
}
