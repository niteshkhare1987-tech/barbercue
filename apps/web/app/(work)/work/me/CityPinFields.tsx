"use client";

import { useEffect, useId, useRef, useState, type KeyboardEvent } from "react";
import {
  citiesForPinLookup,
  cityMatchesPin,
  findIndianCity,
  isValidIndianPin,
  offlinePinCities,
  searchIndianCities,
  type IndianCity,
} from "@barbercue/shared";
import { lookupPincode } from "../../../../lib/pincode";
import styles from "../work.module.css";
import css from "./city-pin.module.css";

const CITY_ERROR = "Pick your city from the list.";

interface PinInfo {
  pin: string;
  /** "District, State" from the lookup; null when only the offline prefix guess was available. */
  place: string | null;
  cities: IndianCity[];
  areas: string[];
}

/** True when this city text may be submitted: a listed city, or the city already saved on the profile. */
export function isAcceptedCity(text: string, savedCity?: string | null): boolean {
  const t = text.trim();
  if (!t) return false;
  return !!findIndianCity(t) || (!!savedCity && t === savedCity.trim());
}

/**
 * PIN code + City for the student profile. City is a combobox over the bundled Indian city list
 * (it must be one of them); a valid PIN is looked up through the existing backend endpoint
 * (falling back to an offline prefix guess) to fill or suggest the city and offer the PIN's areas.
 * The PIN itself is only a typing aid and is not submitted.
 */
export function CityPinFields({
  city,
  onCity,
  locality,
  onArea,
  savedCity,
}: {
  city: string;
  onCity: (city: string) => void;
  locality: string;
  onArea: (area: string) => void;
  savedCity?: string | null;
}) {
  const uid = useId();
  const listId = `${uid}-cities`;
  const [open, setOpen] = useState(false);
  const [active, setActive] = useState(0);
  const [touched, setTouched] = useState(false);
  const [pin, setPin] = useState("");
  const [pinInfo, setPinInfo] = useState<PinInfo | null>(null);
  const [looking, setLooking] = useState(false);
  const inputRef = useRef<HTMLInputElement>(null);
  const cityRef = useRef(city);
  const seq = useRef(0);

  const matches = open ? searchIndianCities(city) : [];
  const expanded = matches.length > 0;
  const activeIndex = Math.min(active, Math.max(matches.length - 1, 0));
  const accepted = isAcceptedCity(city, savedCity);
  const known = findIndianCity(city);

  // Lets the browser block submit with a clear message when the city is not from the list.
  useEffect(() => {
    inputRef.current?.setCustomValidity(city.trim() && !accepted ? CITY_ERROR : "");
  }, [city, accepted]);

  // The lookup resolves later; it must see the city as it is then, not as it was when the PIN was typed.
  useEffect(() => {
    cityRef.current = city;
  }, [city]);

  function changePin(value: string) {
    const digits = value.replace(/\D/g, "").slice(0, 6);
    setPin(digits);
    // Any edit makes an in-flight lookup stale.
    const mine = (seq.current += 1);
    if (!isValidIndianPin(digits)) {
      setPinInfo(null);
      setLooking(false);
      return;
    }
    setLooking(true);
    void lookupPincode(digits).then((found) => {
      if (mine !== seq.current) return;
      const cities = found
        ? citiesForPinLookup({ district: found.district, state: found.state, areas: found.areas, cityName: found.city?.name })
        : offlinePinCities(digits);
      setPinInfo({ pin: digits, place: found ? `${found.district}, ${found.state}` : null, cities, areas: found?.areas.slice(0, 6) ?? [] });
      setLooking(false);
      // Fill the city only when it is empty or not a listed city — never overwrite a real choice.
      if (cities.length === 1 && !findIndianCity(cityRef.current)) onCity(cities[0].name);
    });
  }

  function choose(c: IndianCity) {
    onCity(c.name);
    setOpen(false);
    setTouched(true);
  }

  function keyDown(e: KeyboardEvent<HTMLInputElement>) {
    if (e.key === "ArrowDown") {
      e.preventDefault();
      if (!open) setOpen(true);
      else if (matches.length) setActive((activeIndex + 1) % matches.length);
    } else if (e.key === "ArrowUp" && expanded) {
      e.preventDefault();
      setActive((activeIndex - 1 + matches.length) % matches.length);
    } else if (e.key === "Enter" && expanded) {
      // Inside the profile <form>: Enter picks the highlighted city instead of submitting.
      e.preventDefault();
      choose(matches[activeIndex].city);
    } else if (e.key === "Escape" && expanded) {
      e.preventDefault();
      setOpen(false);
    }
  }

  function blur() {
    setOpen(false);
    setTouched(true);
    // "bangalore " -> "Bengaluru": store the listed spelling.
    if (known && known.name !== city) onCity(known.name);
  }

  const mismatch = !!pinInfo && pinInfo.cities.length > 0 && !!known && !cityMatchesPin(city, pinInfo.cities);
  const cityChoices = pinInfo && pinInfo.cities.length > 1 && !pinInfo.cities.includes(known as IndianCity) ? pinInfo.cities : [];
  const areaChoices = pinInfo && !locality.trim() ? pinInfo.areas : [];
  const listed = (cs: IndianCity[]) => cs.map((c) => c.name).join(" or ");

  return (
    <>
      <div className={styles.field}>
        <label htmlFor={`${uid}-pin`}>PIN code (optional)</label>
        <input
          id={`${uid}-pin`}
          inputMode="numeric"
          autoComplete="postal-code"
          maxLength={6}
          value={pin}
          onChange={(e) => changePin(e.target.value)}
          placeholder="e.g. 201310"
          aria-describedby={`${uid}-pin-note`}
        />
        <div id={`${uid}-pin-note`} role="status" aria-live="polite">
          {!pinInfo && !looking && <span className={styles.hint}>We’ll fill in your city from it.</span>}
          {looking && <span className={css.note}>Looking up PIN…</span>}
          {pinInfo && !looking && pinInfo.cities.length === 0 && (
            <span className={css.note}>
              {pinInfo.place ? `PIN ${pinInfo.pin} is in ${pinInfo.place}. Pick your city from the list.` : `We couldn’t find PIN ${pinInfo.pin}. Type your city instead.`}
            </span>
          )}
          {pinInfo && !looking && pinInfo.cities.length > 0 && cityChoices.length === 0 && (
            <span className={css.note}>
              PIN {pinInfo.pin}: {pinInfo.place ?? `${listed(pinInfo.cities)} area`}
            </span>
          )}
          {cityChoices.length > 0 && !looking && (
            <span className={css.note}>This PIN covers more than one city. Pick yours:</span>
          )}
        </div>
        {cityChoices.length > 0 && !looking && (
          <div className={css.chips} role="group" aria-label={`Cities for PIN ${pinInfo?.pin}`}>
            {cityChoices.map((c) => (
              <button key={c.name} type="button" className={css.chip} onClick={() => choose(c)}>
                {c.name}
              </button>
            ))}
          </div>
        )}
        {areaChoices.length > 0 && !looking && (
          <>
            <span className={css.note}>Your area:</span>
            <div className={css.chips} role="group" aria-label={`Areas for PIN ${pinInfo?.pin}`}>
              {areaChoices.map((a) => (
                <button key={a} type="button" className={css.chip} onClick={() => onArea(a)}>
                  {a}
                </button>
              ))}
            </div>
          </>
        )}
      </div>

      <div className={styles.field}>
        <label htmlFor={`${uid}-city`} id={`${uid}-city-label`}>
          City
        </label>
        <div className={css.combo}>
          <input
            ref={inputRef}
            id={`${uid}-city`}
            required
            type="text"
            role="combobox"
            autoComplete="off"
            aria-autocomplete="list"
            aria-expanded={expanded}
            aria-controls={listId}
            aria-activedescendant={expanded ? `${listId}-${activeIndex}` : undefined}
            aria-invalid={touched && !!city.trim() && !accepted}
            aria-describedby={`${uid}-city-note`}
            value={city}
            onChange={(e) => {
              onCity(e.target.value);
              setActive(0);
              setOpen(true);
            }}
            onFocus={() => setOpen(true)}
            onBlur={blur}
            onKeyDown={keyDown}
            placeholder="Start typing, e.g. Greater Noida"
          />
          {expanded && (
            <ul id={listId} role="listbox" aria-labelledby={`${uid}-city-label`} className={css.list}>
              {matches.map((m, i) => (
                <li
                  key={m.city.name}
                  id={`${listId}-${i}`}
                  role="option"
                  aria-selected={i === activeIndex}
                  className={`${css.option} ${i === activeIndex ? css.optionActive : ""}`}
                  // onMouseDown, not onClick: the input's blur would close the list before a click lands.
                  onMouseDown={(e) => {
                    e.preventDefault();
                    choose(m.city);
                  }}
                  onMouseEnter={() => setActive(i)}
                >
                  <span>
                    {m.city.name}
                    {m.matchedAlias && <span className={css.optionState}> ({m.matchedAlias})</span>}
                  </span>
                  <span className={css.optionState}>{m.city.state}</span>
                </li>
              ))}
            </ul>
          )}
        </div>
        <div id={`${uid}-city-note`} aria-live="polite">
          {touched && city.trim() && !accepted ? (
            <span className={css.invalid}>{CITY_ERROR}</span>
          ) : mismatch && pinInfo ? (
            <span className={css.warn}>
              {known?.name} doesn’t match PIN {pinInfo.pin} ({listed(pinInfo.cities)}). Please check the city or the PIN.
            </span>
          ) : known ? (
            <span className={styles.hint}>{known.state}</span>
          ) : open && city.trim().length >= 2 && !expanded && !accepted ? (
            <span className={css.invalid}>No matching city. Check the spelling.</span>
          ) : null}
        </div>
      </div>
    </>
  );
}
