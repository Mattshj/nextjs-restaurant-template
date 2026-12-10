import {
  PASSWORD_RESET_LINK_MINUTES,
  VERIFICATION_LINK_HOURS,
} from "@/lib/accounts/rules";
import type { AccountEmailDetails, AccountEmailKind } from "@/lib/db/schema";

import type { EmailContent } from "./mailer";
import { siteLink } from "./site-link";

const hours = (count: number) => (count === 1 ? "1 hour" : `${count} hours`);

/**
 * The emails about a guest account: confirming the email address, telling
 * someone who signs up again that they already have an account, and
 * resetting a password. Plain text, like the booking emails, with nothing
 * but the guest's name and the links.
 *
 * @param siteUrl - the site's base URL, for links that carry no token.
 * @throws if a verification or reset email has lost its link, which
 *   happens only once it has been sent or given up on.
 */
export function renderAccountEmail(
  kind: AccountEmailKind,
  details: AccountEmailDetails,
  siteUrl: URL,
): EmailContent {
  const greeting = [`Hi ${details.name},`, ""];
  const signOff = ["", "Hearthwick", ""];

  switch (kind) {
    case "account_verification":
      return {
        subject: "Confirm your email for Hearthwick",
        text: [
          ...greeting,
          "Confirm your email address to finish creating your Hearthwick account:",
          "",
          tokenLink(kind, details),
          "",
          `The link works for ${hours(VERIFICATION_LINK_HOURS)}. If you didn't create an account, you can ignore this email.`,
          ...signOff,
        ].join("\n"),
      };
    case "account_exists":
      return {
        subject: "You already have a Hearthwick account",
        text: [
          ...greeting,
          "Someone tried to create a Hearthwick account with this email address, but you already have one.",
          "",
          `To sign in, go to ${siteLink(siteUrl, "sign-in")}`,
          `Forgot your password? Reset it at ${siteLink(siteUrl, "forgot-password")}`,
          "",
          "If this wasn't you, you can ignore this email: nothing has changed.",
          ...signOff,
        ].join("\n"),
      };
    case "password_reset":
      return {
        subject: "Reset your Hearthwick password",
        text: [
          ...greeting,
          "To choose a new password for your Hearthwick account, go to:",
          "",
          tokenLink(kind, details),
          "",
          `The link works for ${PASSWORD_RESET_LINK_MINUTES} minutes. If you didn't ask to reset your password, you can ignore this email: it stays the same.`,
          ...signOff,
        ].join("\n"),
      };
  }
}

function tokenLink(kind: AccountEmailKind, details: AccountEmailDetails) {
  if (!details.url) throw new Error(`The ${kind} email has no link.`);
  return details.url;
}
