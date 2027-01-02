/** The email driver lives in @vywal/shared/server so the worker can send campaign emails too. */
export {
  EmailConfigError,
  appBaseUrl,
  getEmailDriver,
  mockEmailDriver,
  resendDriver,
  type EmailDriver,
  type EmailMessage,
} from "@vywal/shared/server";
