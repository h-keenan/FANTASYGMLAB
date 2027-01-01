/** The plain text of a React children value (strings and numbers, flat or in arrays), or '' when it holds anything else (an element). */
export function spokenText(children: unknown): string {
  if (typeof children === 'string') return children;
  if (typeof children === 'number') return String(children);
  if (Array.isArray(children)) {
    let out = '';
    for (const child of children) {
      if (child === null || child === undefined || typeof child === 'boolean') continue;
      const part = spokenText(child);
      if (part === '' && typeof child === 'object') return '';
      out += part;
    }
    return out;
  }
  return '';
}
