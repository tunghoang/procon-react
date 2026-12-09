import { useEffect, useState } from "react";
import { api } from "../api/commons";
import { SERVICE_API } from "../config/env";
import {
	SERVER_CLOCK_MAX_AGE_MS,
	ensureServerClock,
	serverClockState,
	subscribeServerClock,
	syncServerClock,
} from "./server-clock";

/** GET /question/time (team-manager; same server clock as the game engine). */
export const fetchServerTime = () => api.get(`${SERVICE_API}/question/time`);

/** Measure now, even if a recent measurement exists (the navbar button). */
export const resyncServerClock = () => syncServerClock(fetchServerTime);

/**
 * The current {offsetMs, rttMs, syncedAt}. Mounting it starts a measurement if
 * none is fresh and keeps it fresh while mounted. All users share one.
 */
export const useServerClock = () => {
	const [clock, setClock] = useState(serverClockState);
	useEffect(() => {
		const unsubscribe = subscribeServerClock(setClock);
		ensureServerClock(fetchServerTime);
		const timer = setInterval(
			() => ensureServerClock(fetchServerTime),
			SERVER_CLOCK_MAX_AGE_MS,
		);
		return () => {
			unsubscribe();
			clearInterval(timer);
		};
	}, []);
	return clock;
};
