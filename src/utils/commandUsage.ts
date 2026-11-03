import { config } from "../config.js";

export function prefixUsage(commandName: string): string {
  return `${config.prefix}${commandName}`;
}

export function slashUsage(commandName: string): string {
  return `/${commandName}`;
}
