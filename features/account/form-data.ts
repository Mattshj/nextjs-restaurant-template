/**
 * A text field from a posted form, or `""` when it's missing or a file:
 * Server Actions can be posted anything.
 */
export function field(formData: FormData, name: string): string {
  const value = formData.get(name);
  return typeof value === "string" ? value : "";
}
