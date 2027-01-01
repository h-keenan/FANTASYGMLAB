/** The device's IANA time zone as a request body (`{}` when the device does not say), sent where a friends league starts its clock. */
export function simDeviceTimeZone(): { time_zone?: string } {
  try {
    const zone = Intl.DateTimeFormat().resolvedOptions().timeZone;
    return zone ? { time_zone: zone } : {};
  } catch {
    return {};
  }
}
