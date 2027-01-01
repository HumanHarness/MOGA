// A question that offers packages from the Marketplace, known by their names (@scope/name) written in it. Nobody
// answering is no yes to those: the agent goes on without them (agent/import-consent.ts), and the card says so.
type Asked = { question: string; options: { label: string; description?: string }[] };

const PACKAGE = /@[a-z0-9][a-z0-9-]*\/[a-z0-9][a-z0-9-]*/g;

/** The scoped packages a text names. */
export const packagesIn = (text: string): string[] => text.match(PACKAGE) ?? [];
/** Whether a text names this package, whole (@moga/motion is not in "@moga/motion-poster"). */
export const namesPackage = (text: string, name: string) => (name.startsWith('@') ? packagesIn(text).includes(name) : text.split(/[^a-z0-9-]+/).includes(name));

export const optionText = (o: Asked['options'][number]) => `${o.label} ${o.description ?? ''}`;

/** Whether a question is about bringing packages in. */
export const offersPackage = (q: Asked) => packagesIn([q.question, ...q.options.map(optionText)].join(' ')).length > 0;
