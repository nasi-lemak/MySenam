import { english } from "./english";

/**
 * English: Signing in: /login, /register, /forgot-password, /reset-password, /oauth.
 *
 * The same keys in Malay, Chinese and Tamil are ./ms/auth.ts, ./zh/auth.ts and ./ta/auth.ts
 * (which part a phrase goes in: docs/product/regions-and-tax.md, *Languages*).
 */
export default english({
  // Sign in / register
  "auth.welcomeBack": "Welcome back",
  "auth.createAccount": "Create an account",
  "auth.signInIntro": "Sign in to see and manage your bookings.",
  "auth.registerIntro": "Register to keep all your bookings in one place.",
  "auth.register": "Register",
  "auth.chooseMode": "Sign in or register",
  "auth.name": "Name",
  "auth.password": "Password",
  "auth.showPassword": "Show password",
  "auth.hidePassword": "Hide password",
  "auth.creating": "Create account",
  "reset.forgot": "Forgot your password?",
  "reset.title": "Forgot your password",
  "reset.intro": "Enter the email you signed up with. If it has an account, we will email you a link to set a new password.",
  "reset.send": "Email me a link",
  "reset.sent": "If {email} has an account, a link is on its way. It works for 30 minutes. Check your spam folder too.",
  "reset.newTitle": "Set a new password",
  "reset.save": "Save and sign in",
  "reset.done": "Your password is changed, and you are signed out everywhere else.",
  "reset.back": "Back to sign in",
  "reset.continue": "Continue",
  "auth.google": "Continue with Google",
  "auth.or": "or",
  "su7.intro": "Enter your email address. We will email you a link to finish creating your account.",
  "su7.send": "Email me a link",
  "su7.checkTitle": "Check your email",
  "su7.check": "An email is on its way to {email}. Open the link in it within {minutes} minutes to finish creating your account. If this address already has an account, the email says how to sign in instead.",
  "su7.notArrived": "Nothing after a few minutes? Check your spam folder, or try again.",
  "su7.otherAddress": "Use another address",
  "su7.finishTitle": "Finish creating your account",
  "su7.finishIntro": "For {email}. Choose your name, phone number and password.",
  "su7.checking": "Checking your link…",
  "su7.noToken": "This link is not complete. Open the link in the email again.",
  "su7.startAgain": "Ask for a new link",
  "su7.signIn": "Sign in",
  // The customer's booking and payment flows, round 8 (q8a.)
  "q8a.auth.cancelled": "Signing in with Google was cancelled.",
  "q8a.auth.unverified": "Google has not confirmed this email address. Sign up or sign in with your email address instead.",
  "q8a.auth.expired": "That sign-in did not start here, or took too long. Try again.",
  "q8a.auth.noemail": "Google did not share an email address.",
  "q8a.auth.unavailable": "Signing in with Google is not set up here.",
  "r9a.page.title": "Choose your password",
  "r9a.page.intro": "You were invited to the staff dashboard. Choose the password you will sign in with; nobody else will know it.",
  "r9a.page.save": "Set password and sign in",
  "r9a.page.done": "Your password is set and you are signed in.",
  "r9a.page.expired": "Ask whoever invited you to send it again.",
});
