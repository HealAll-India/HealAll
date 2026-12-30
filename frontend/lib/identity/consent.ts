/**
 * What a member agrees to before an ID check. The API stores the version with
 * their consent and refuses any other, so change both together:
 * CONSENT_VERSION in backend/app/services/identity_service.py.
 */
export const CONSENT_VERSION = "2026-12-30";

export interface ConsentPoint {
  title: string;
  text: string;
}

export const AADHAAR_CONSENT: readonly ConsentPoint[] = [
  {
    title: "What we read",
    text: "The QR code holds your name, date of birth, gender, address, photo, a scrambled copy of your phone and email, and the last 4 digits of your Aadhaar number. It does not hold the full number.",
  },
  {
    title: "Why",
    text: "To check that UIDAI issued it, that the name matches your HealAll name, and that you are 18 or over. Then you can see the exact address of someone who accepts your help.",
  },
  {
    title: "What we keep",
    text: "That you passed, the last 4 digits, and when you agreed. Your photo or file never leaves this device, and we don't save the rest of the QR code.",
  },
  {
    title: "Your choice",
    text: "Aadhaar is optional: another ID works just as well. You need a verified ID only to see the exact address of someone you help. Asking for help, or helping without a visit, never needs one. You can remove your check here at any time.",
  },
];

export const OTHER_ID_CONSENT: readonly ConsentPoint[] = [
  {
    title: "What we see",
    text: "The picture you send, with the ID number covered. Any file details, such as where a photo was taken, are removed first.",
  },
  {
    title: "Why",
    text: "So a HealAll admin can check that the name matches your HealAll name and that you are 18 or over. Then you can see the exact address of someone who accepts your help.",
  },
  {
    title: "What we keep",
    text: "Which kind of ID it was, the result, and when you agreed. Only admins can open the picture. We record who opened it and when, and keep that record while your account is open. The picture is deleted when they decide, and after 30 days at the latest.",
  },
  {
    title: "Your choice",
    text: "You need a verified ID only to see the exact address of someone you help. Asking for help, or helping without a visit, never needs one. You can take the picture back or remove your check here at any time.",
  },
];
