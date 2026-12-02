// Capitalises the first letter of a value so it can be appended to a camelCase class name: `is${cap(tone)}` -> isGood.
// Used in: components and pages that build a class name from a value (the matching class is defined in the component's css).
export const cap = (value) => {
  const text = String(value ?? '')
  return text.charAt(0).toUpperCase() + text.slice(1)
}
