import { nowLocal } from './fmt';

// Same rule as the server: still booked, and the patient has not arrived.
export const canSwap = (bk) => bk.Status === 'Confirmed' && !bk.CheckInTime;

// A token whose time is over (only possible today). when: "YYYY-MM-DD HH:mm" or a booking's ConfirmTime.
export const timePassed = (when) => String(when).slice(0, 16).replace(' ', 'T') < nowLocal();
