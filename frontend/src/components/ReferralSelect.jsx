import ClinicListSelect from './ClinicListSelect';

// Referral drop-down for patient registration.
export default function ReferralSelect(props) {
  return <ClinicListSelect field="referral" name="Referral" {...props} />;
}
