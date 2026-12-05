/**
 * The error for a refused upload or download (Plan 108). Cloud storage explains a refusal in an
 * XML body (`<Code>`, `<Message>`); keep both so the log says why, not only the status.
 */
export function storageError(step: string, status: number, body: string): string {
  const code = /<Code>([^<]*)<\/Code>/.exec(body)?.[1];
  const message = /<Message>([^<]*)<\/Message>/.exec(body)?.[1];
  if (!code) return `${step}: ${status}`;
  return `${step}: ${status} ${code}${message ? ` (${message})` : ''}`;
}
