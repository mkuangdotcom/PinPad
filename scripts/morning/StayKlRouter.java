import java.util.ArrayList;
import java.util.Comparator;
import java.util.List;

/**
 * Earliest home-to-work arrival for a fixed timetable realization and destination.
 * Each round allows one additional vehicle. Within a trip, scan alighting positions
 * backwards so a boarding choice can only lead to a later stop on the same vehicle.
 */
final class StayKlRouter {
    static final int NEVER = Integer.MAX_VALUE;
    static final int BOARD_MARGIN = 60;

    record Run(String line, String routeId, int[] stops, int[] arrivals, int[] departures,
               boolean[] pickup, boolean[] dropOff) {}
    record Transfer(int to, int seconds) {}
    record Ride(Run run, int board, int alight, int onwardWalk, Ride next, int finish) {
        int departure() { return run.departures[board]; }
    }
    record Result(int seconds, int firstWalk, Ride ride) {}

    /** Sorted departures with their best suffix. Later departures with earlier arrivals dominate. */
    static final class Profile {
        final ArrayList<Ride> rides = new ArrayList<>();
        void seal() {
            rides.sort(Comparator.comparingInt(Ride::departure).reversed().thenComparingInt(Ride::finish));
            int size = 0, best = NEVER;
            for (int i = 0; i < rides.size(); i++) {
                Ride ride = rides.get(i);
                if (ride.finish < best) {
                    rides.set(size++, ride);
                    best = ride.finish;
                }
            }
            rides.subList(size, rides.size()).clear();
            java.util.Collections.reverse(rides);
        }
        Ride catchAfter(int atStop, int margin) {
            int earliest = atStop + margin;
            int lo = 0, hi = rides.size();
            while (lo < hi) {
                int mid = (lo + hi) >>> 1;
                if (rides.get(mid).departure() < earliest) lo = mid + 1;
                else hi = mid;
            }
            return lo == rides.size() ? null : rides.get(lo);
        }
    }

    final Profile[] profiles;
    final int margin;

    StayKlRouter(List<Run> runs, List<List<Transfer>> transfers, int[] finalWalk,
                 int firstDeparture, int latestArrival, int maxRides, int margin) {
        this.margin = margin;
        Profile[] previous = null;
        for (int round = 0; round < maxRides; round++) {
            Profile[] current = new Profile[finalWalk.length];
            for (Run run : runs) {
                int end = run.stops.length - 1;
                if (run.arrivals[end] < firstDeparture || run.departures[0] > latestArrival) continue;
                int best = NEVER, alight = -1, onwardWalk = 0;
                Ride next = null;
                for (int i = end; i >= 0; i--) {
                    int stop = run.stops[i];
                    if (alight >= 0 && run.pickup[i] && run.departures[i] >= firstDeparture) {
                        if (current[stop] == null) current[stop] = new Profile();
                        current[stop].rides.add(new Ride(run, i, alight, onwardWalk, next, best));
                    }
                    if (!run.dropOff[i] || run.arrivals[i] > latestArrival) continue;
                    if (finalWalk[stop] != NEVER) {
                        int finish = run.arrivals[i] + finalWalk[stop];
                        if (finish < best && finish <= latestArrival) {
                            best = finish; alight = i; onwardWalk = finalWalk[stop]; next = null;
                        }
                    }
                    if (previous == null) continue;
                    // Includes a zero-length change at the same stop. Transfers are directional.
                    for (Transfer transfer : transfers.get(stop)) {
                        Profile candidates = previous[transfer.to];
                        if (candidates == null) continue;
                        Ride ride = candidates.catchAfter(run.arrivals[i] + transfer.seconds, margin);
                        if (ride != null && ride.finish < best) {
                            best = ride.finish; alight = i; onwardWalk = transfer.seconds; next = ride;
                        }
                    }
                }
            }
            for (Profile profile : current) if (profile != null) profile.seal();
            previous = current;
        }
        profiles = previous;
    }

    /** Direct walking competes with every reachable transit boarding. Times are in seconds. */
    Result route(int departure, int horizon, int directSeconds, int[] accessStops, int[] walkSeconds) {
        int best = directSeconds <= horizon ? directSeconds : NEVER;
        Result result = best == NEVER ? null : new Result(best, best, null);
        for (int i = 0; i < accessStops.length; i++) {
            Profile profile = profiles[accessStops[i]];
            if (profile == null) continue;
            Ride ride = profile.catchAfter(departure + walkSeconds[i], margin);
            if (ride == null) continue;
            int duration = ride.finish - departure;
            if (duration <= horizon && duration < best) {
                best = duration;
                result = new Result(best, walkSeconds[i], ride);
            }
        }
        return result;
    }
}
