import { Dog, GraduationCap, HeartHandshake, House, PawPrint, Scissors, Stethoscope, Store, type LucideProps } from "lucide-react";
import type { BusinessType } from "@wt/shared";

const ICONS = {
  walker: PawPrint,
  vet: Stethoscope,
  groomer: Scissors,
  trainer: GraduationCap,
  sitter: Dog,
  kennel: House,
  shelter: HeartHandshake,
  other: Store,
} as const;

export function TypeIcon({ type, ...props }: { type: BusinessType } & LucideProps) {
  const Icon = ICONS[type];
  return <Icon aria-hidden {...props} />;
}
