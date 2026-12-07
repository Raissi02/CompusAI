import { z } from "zod";

const emailAddress = z.string().trim().min(1, "Enter an email address.").max(320).email();
const requiredConsent = z.literal(true, {
  error: "Consent is required to send this request.",
});

export const publicAdmissionSchema = z.object({
  name: z.string().trim().min(2, "Enter at least 2 characters.").max(160),
  email: emailAddress,
  phone: z.string().trim().min(7, "Enter a valid phone number.").max(32),
  program: z.string().trim().min(2, "Enter a programme.").max(180),
  institution: z.enum(["IIT", "ISB"]),
  consent: requiredConsent,
});

export const publicContactSchema = z.object({
  name: z.string().trim().min(2).max(160),
  email: emailAddress,
  message: z.string().trim().min(10).max(4000),
  consent: requiredConsent,
});

export const newsletterSchema = z.object({
  email: emailAddress,
  consent: requiredConsent,
});

export type PublicAdmissionInput = z.infer<typeof publicAdmissionSchema>;
export type PublicContactInput = z.infer<typeof publicContactSchema>;
export type NewsletterInput = z.infer<typeof newsletterSchema>;
