// Links shown in the popup's support card and the settings page.
// Leave a link empty ("") to hide it; fill them in when the services exist.

export const LINKS = {
  /** The project's GitHub page (for stars, issues and docs). */
  github: "https://github.com/babarqureshi16/browser-bridge",
  /** A donation page, e.g. https://github.com/sponsors/<you> or https://buymeacoffee.com/<you>. */
  support: "",
  /** Where people sign up to hear about Pro, e.g. a Google Form or a Lemon Squeezy email list. */
  proWaitlist: "",
} as const;

/** The support card only appears after the user has seen the extension work a few times. */
export const SUPPORT_CARD_MIN_ACTIONS = 10;
