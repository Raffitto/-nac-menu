import React from "react";
import { capacityStatement, outcomeCounts, paceReservations, reservationConflicts, sourceCounts } from "../pro/phase3";
import { strictWindow } from "../pro/phase4";
import { isVipArrival } from "../pro/phase5Reservations";
import { ServicePeriodForm } from "./ReservationDesk";

export default function ReceptionPace({ state, reservations, periods = null, onCreatePeriod = null }) {
  const pace = paceReservations(reservations);
  const capacity = capacityStatement(state.tables || []);
  const conflicts = reservationConflicts(reservations, strictWindow);
  const outcomes = outcomeCounts(state.reservations || []);
  const sources = sourceCounts(state.reservations || []);
  const named = Array.isArray(periods) ? periods : [];
  const vips = (state.reservations || []).filter((row) => ["booked", "arrived"].includes(row.status) && state.guests?.find((guest) => guest.id === row.guestId)?.vip === true);
  const arrivedVips = (state.reservations || []).filter((row) => isVipArrival(row, state.guests?.find((guest) => guest.id === row.guestId)));
  return (
    <div className="desk-timeline" aria-label="Reservation pacing">
      <p>
        {pace.definition}
        {" "}
        {named.length
          ? `Named service periods: ${named.map((period) => `${period.name} ${period.startsAt}–${period.endsAt}${period.active ? "" : " inactive"}`).join(", ")}.`
          : "Named service periods are not configured, so these are clock hours."}
      </p>
      {onCreatePeriod && <ServicePeriodForm onCreate={onCreatePeriod} />}
      <p>
        {capacity.status === "verified"
          ? `Verified seats ${capacity.seats}.`
          : capacity.status === "operational_estimate_not_surveyed"
            ? `Operational seat estimate ${capacity.seats} across ${capacity.tables} tables. This is not a surveyed capacity.`
            : "Seat capacity is not verified, so utilization is not calculated."}
      </p>
      <p>Busiest recorded hour: {pace.peakHour || "not available"} · {pace.peakStatus}.</p>
      {pace.missingTime > 0 && <p>{pace.missingTime} active reservations have no recorded time and are left out of the hours.</p>}
      {pace.hours.length === 0 && <p>No reservation hour is recorded for this view.</p>}
      {pace.hours.map((hour) => (
        <p key={hour.hour}>{hour.hour}: {hour.parties} parties · {hour.covers} recorded covers{hour.missingCovers ? ` · ${hour.missingCovers} missing party size` : ""}</p>
      ))}
      <p>Upcoming overlaps: {conflicts.conflicts.length}. Reservations without a saved duration: {conflicts.durationMissing}. A missing duration is not treated as 90 minutes. Reception chooses the table.</p>
      <p>{arrivedVips.length ? `VIP arrival: ${arrivedVips.map((row) => state.guests?.find((guest) => guest.id === row.guestId)?.name || "Guest").join(", ")}.` : "No arrived VIP is recorded in this view."}</p>
      <p>VIP arrivals still booked or arrived: {vips.length}.</p>
      <p>Cancelled {outcomes.cancelled} · No-show {outcomes.noShow}. Source: {outcomes.source}.</p>
      <p>{sources.ok ? sources.counts.map((row) => `${row.source} ${row.count}`).join(", ") : "Reservation source is not recorded."}</p>
      <p>Drag a party on the floor. This board does not move a reservation onto a time that has not been saved.</p>
    </div>
  );
}
