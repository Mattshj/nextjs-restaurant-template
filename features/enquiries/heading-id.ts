/**
 * The id of an enquiry's heading, where focus goes after its status
 * changes. Apart from the client components, as the server renders it.
 */
export function enquiryHeadingId(enquiryId: string): string {
  return `enquiry-${enquiryId}`;
}
