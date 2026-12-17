// What the server and the owner's computer both need to know about outgoing mail.
export const MAX_REPLY = 20_000;
export const DAILY_REPLIES = 20;

// Whoever gets the email should know that no person wrote it.
export const footer = (address) => `\n\n-- \nWritten by an AI agent. ${address} is the address of the agent, and the owner approved this reply.`;
export const replySubject = (subject) => (/^re:/i.test(subject) ? subject : `Re: ${subject}`).replace(/\s+/g, " ").trim().slice(0, 300);
