"use client";

import MedicationAdministrationForm from "@/features/care/manager/emar/components/MedicationAdministrationForm";

type Props = {
  serviceUserId: string;
  onSaved?: () => void;
  entryTime?: string;
};

export default function MedicationForm({
  serviceUserId,
  onSaved,
  entryTime,
}: Props) {
  return (
    <MedicationAdministrationForm
      key={serviceUserId}
      serviceUserId={serviceUserId}
      onSaved={onSaved}
      entryTime={entryTime}
    />
  );
}