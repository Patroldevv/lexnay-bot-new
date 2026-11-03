import { MessageFlags } from "discord.js";

export const componentsV2Flags = MessageFlags.IsComponentsV2;

export function textDisplay(content: string): Record<string, unknown> {
  return {
    type: 10,
    content
  };
}

export function thumbnail(url: string, description: string): Record<string, unknown> {
  return {
    type: 11,
    media: {
      url
    },
    description
  };
}

export function section(accessory: Record<string, unknown>, ...components: Record<string, unknown>[]): Record<string, unknown> {
  return {
    type: 9,
    components,
    accessory
  };
}

export function container(...components: Record<string, unknown>[]): Record<string, unknown> {
  return {
    type: 17,
    accent_color: 0x5865f2,
    components
  };
}

export function infoPanel(title: string, lines: string[]): Record<string, unknown>[] {
  return [
    container(
      textDisplay(`## ${title}`),
      textDisplay(lines.map((line) => `- ${line}`).join("\n"))
    )
  ];
}
