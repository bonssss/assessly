interface PaymentAccess {
  package?: { scope?: string } | null;
  department?: { name: string } | null;
}

/** Describes what a payment unlocks once approved. */
export const paymentAccess = (payment: PaymentAccess): string => {
  if (payment.package?.scope === "ALL_DEPARTMENTS") return "All departments";
  return payment.department?.name ?? "No department chosen";
};
