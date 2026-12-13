/** The same page in another language: only the leading /en, /ur or /ar segment changes. */
export const pathInLanguage = (path: string, code: string) => path.replace(/^\/[a-z]{2}(?=\/|$)/, `/${code}`);
