"use client";

import {
  createContext,
  useActionState,
  useContext,
  useEffect,
  useRef,
  type ReactNode,
} from "react";
import { toast } from "sonner";

import { Button } from "@/components/ui/button";
import { ENQUIRY_STATUS_LABELS, ENQUIRY_STATUSES } from "@/lib/enquiries/rules";
import type { StaffEnquiry } from "@/lib/types";

import { changeEnquiryStatusAction, type EnquiryStatusState } from "./actions";
import { enquiryHeadingId } from "./heading-id";

const idle: EnquiryStatusState = {
  enquiryId: null,
  status: null,
  message: null,
};

const StatusContext = createContext<{
  formAction: (formData: FormData) => void;
  pending: boolean;
} | null>(null);

type StatusChangesProps = {
  /** Makes the change: the Server Action by default; tests inject one. */
  action?: (
    previous: EnquiryStatusState,
    formData: FormData,
  ) => Promise<EnquiryStatusState>;
  /** The server-rendered list. */
  children: ReactNode;
};

/**
 * Runs the status changes for a list of enquiries. It wraps the list
 * rather than living in each card, because a change can take its card out
 * of the list (marking one contacted while only new ones are shown): the
 * outcome is said in a toast, and focus goes to the enquiry's heading, or
 * to the list if it has gone.
 */
export function StatusChanges({
  action = changeEnquiryStatusAction,
  children,
}: StatusChangesProps) {
  const [state, formAction, pending] = useActionState(action, idle);
  const listRef = useRef<HTMLDivElement>(null);
  // Effects run again when Next.js brings a hidden page back.
  const announced = useRef(idle);

  useEffect(() => {
    if (!state.enquiryId || announced.current === state) return;
    announced.current = state;
    if (state.status) {
      toast.success(
        `Enquiry marked ${ENQUIRY_STATUS_LABELS[state.status].label.toLowerCase()}`,
      );
    } else {
      toast.error(state.message);
    }
    const heading = document.getElementById(enquiryHeadingId(state.enquiryId));
    (heading ?? listRef.current)?.focus({ preventScroll: true });
  }, [state]);

  return (
    <StatusContext value={{ formAction, pending }}>
      <div ref={listRef} tabIndex={-1} className="outline-none">
        {children}
      </div>
    </StatusContext>
  );
}

type StatusButtonsProps = {
  enquiry: Pick<StaffEnquiry, "id" | "name" | "status">;
};

/**
 * Buttons moving one enquiry to each of the other statuses. A plain form,
 * so it works before hydration. Each button names the guest for screen
 * readers, since every card has the same ones.
 */
export function StatusButtons({ enquiry }: StatusButtonsProps) {
  const changes = useContext(StatusContext);
  if (!changes) throw new Error("StatusButtons must be inside StatusChanges.");

  return (
    <form action={changes.formAction} className="flex flex-wrap gap-2">
      <input type="hidden" name="enquiryId" value={enquiry.id} />
      <input type="hidden" name="from" value={enquiry.status} />
      {ENQUIRY_STATUSES.filter((status) => status !== enquiry.status).map(
        (status) => {
          const { action } = ENQUIRY_STATUS_LABELS[status];
          return (
            <Button
              key={status}
              type="submit"
              name="to"
              value={status}
              size="sm"
              // The usual next step for a new enquiry stands out.
              variant={
                enquiry.status === "new" && status === "contacted"
                  ? "primary"
                  : "outline"
              }
              disabled={changes.pending}
              // Starts with the visible words, so voice control works.
              aria-label={`${action}: ${enquiry.name}`}
            >
              {action}
            </Button>
          );
        },
      )}
    </form>
  );
}
