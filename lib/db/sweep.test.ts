import { describe, expect, it } from "vitest";

import {
  ACCOUNT_EMAIL_WINDOW_MINUTES,
  GUEST_SIGN_IN_ATTEMPT_WINDOW_MINUTES,
  PASSWORD_RESET_WINDOW_MINUTES,
} from "@/lib/accounts/rules";
import { SIGN_IN_ATTEMPT_WINDOW_MINUTES } from "@/lib/auth/rules";
import {
  HOLD_ATTEMPT_WINDOW_MINUTES,
  HOLD_MINUTES,
  MANAGE_ATTEMPT_WINDOW_MINUTES,
} from "@/lib/booking";
import { ORDER_ATTEMPT_WINDOW_MINUTES } from "@/lib/orders";
import { ENQUIRY_WINDOW_MINUTES } from "@/lib/enquiries/rules";

import { HOLD_KEEP_MINUTES, RATE_LIMIT_KEEP_HOURS } from "./sweep";

describe("sweep retention", () => {
  it("keeps rate-limit rows longer than any limiter's window", () => {
    const windows = [
      HOLD_ATTEMPT_WINDOW_MINUTES,
      MANAGE_ATTEMPT_WINDOW_MINUTES,
      SIGN_IN_ATTEMPT_WINDOW_MINUTES,
      GUEST_SIGN_IN_ATTEMPT_WINDOW_MINUTES,
      ACCOUNT_EMAIL_WINDOW_MINUTES,
      PASSWORD_RESET_WINDOW_MINUTES,
      ORDER_ATTEMPT_WINDOW_MINUTES,
      ENQUIRY_WINDOW_MINUTES,
    ];

    expect(RATE_LIMIT_KEEP_HOURS * 60).toBeGreaterThan(Math.max(...windows));
  });

  it("keeps an expired hold for a while after it expires", () => {
    expect(HOLD_KEEP_MINUTES).toBeGreaterThanOrEqual(HOLD_MINUTES);
  });
});
