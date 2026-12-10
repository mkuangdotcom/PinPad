import com.conveyal.gtfs.GTFSFeed;
import com.conveyal.osmlib.OSM;
import com.conveyal.r5.analyst.cluster.RegionalTask;
import com.conveyal.r5.analyst.cluster.TransportNetworkConfig;
import com.conveyal.r5.api.util.TransitModes;
import com.conveyal.r5.profile.FastRaptorWorker;
import com.conveyal.r5.profile.StreetMode;
import com.conveyal.r5.streets.Split;
import com.conveyal.r5.streets.StreetLayer;
import com.conveyal.r5.streets.StreetRouter;
import com.conveyal.r5.transit.*;
import com.fasterxml.jackson.databind.ObjectMapper;
import com.fasterxml.jackson.databind.JsonNode;
import com.fasterxml.jackson.annotation.JsonAutoDetect;
import com.fasterxml.jackson.annotation.PropertyAccessor;
import gnu.trove.map.TIntIntMap;
import gnu.trove.map.hash.TIntIntHashMap;
import java.nio.file.Path;
import java.time.LocalDate;
import java.util.*;
import java.util.zip.ZipFile;

/** Build dated KL timetables and walking costs, then compare StayKL arrivals against native R5. */
class MorningPilot {
    static final ObjectMapper JSON = new ObjectMapper().setVisibility(PropertyAccessor.FIELD, JsonAutoDetect.Visibility.ANY);
    static final int START = 7 * 3600 + 30 * 60, END = 8 * 3600, HORIZON = 90 * 60;
    static final float SPEED = 4.6f / 3.6f;
    static final int DRAWS = 12;
    static final LocalDate DATE = LocalDate.of(2026, 12, 9);
    static final List<String> FEEDS = List.of("rapid-rail-kl", "rapid-bus-mrtfeeder", "rapid-bus-kl");

    record Place(String id, double lat, double lng, Integer entranceSeconds, String unknown) {}
    static List<Place> places(JsonNode rows) {
        var result = new ArrayList<Place>();
        for (var row : rows) result.add(new Place(row.get("id").asText(), row.get("lat").asDouble(),
                row.get("lng").asDouble(), row.hasNonNull("entranceSeconds") ? row.get("entranceSeconds").asInt() : null,
                row.hasNonNull("unknown") ? row.get("unknown").asText() : null));
        return result;
    }
    record Walks(Place point, StreetRouter router, Split split, TIntIntMap stops, String unknown) {}
    record Leg(String line, String routeId, String from, String to, String boardStop, String alightStop, int boardTime, int rideSeconds, int transferSeconds) {}
    record Journey(int seconds, int firstWalk, int finalWalk, List<Leg> legs) {}
    record Observation(String home, String destination, int minute, int draw, Journey journey, Integer r5Seconds) {}

    static TransportNetwork build(Path inputs) throws Exception {
        var config = new TransportNetworkConfig();
        var network = new TransportNetwork();
        var streets = new StreetLayer(config);
        var osm = OSM.newWritableTempFile();
        osm.intersectionDetection = true;
        try {
            osm.readFromFile(inputs.resolve("kl-walk.osm.pbf").toString());
            streets.loadFromOsm(osm, config.pruneIslands, false);
        } finally { osm.close(); }
        network.streetLayer = streets;
        streets.parentNetwork = network;
        streets.indexStreets();
        var transit = new TransitLayer(config);
        var transfers = new GtfsTransferLoader(transit, config.transfers);
        for (String category : FEEDS) {
            try (var feed = GTFSFeed.newWritableInMemory();
                 var zip = new ZipFile(inputs.resolve(category + ".zip").toFile())) {
                feed.loadFromFile(zip, category);
                if (!feed.errors.isEmpty() || feed.patterns.isEmpty())
                    throw new IllegalArgumentException("Invalid pilot GTFS: " + category + " " + feed.errors);
                transit.loadFromGtfs(feed, transfers);
            }
        }
        network.transitLayer = transit;
        transit.parentNetwork = network;
        streets.associateStops(transit);
        streets.buildEdgeLists();
        network.rebuildTransientIndexes();
        new TransferFinder(network, transfers).findTransfers();
        return network;
    }

    static RegionalTask request() {
        var task = new RegionalTask();
        task.date = DATE;
        task.fromTime = START;
        task.toTime = END + 60; // R5's time window is right-open.
        task.walkSpeed = SPEED;
        task.maxTripDurationMinutes = HORIZON / 60;
        task.maxRides = 4;
        task.transitModes = EnumSet.allOf(TransitModes.class);
        return task;
    }

    static Walks walk(TransportNetwork net, Place point, boolean egress) {
        var sr = new StreetRouter(net.streetLayer);
        sr.profileRequest = request();
        sr.profileRequest.reverseSearch = egress;
        sr.streetMode = StreetMode.WALK;
        sr.timeLimitSeconds = egress ? 20 * 60 + 1 : HORIZON + 1;
        var stops = new TIntIntHashMap();
        String missing = point.unknown;
        Split split = null;
        if (missing == null) {
            if (sr.setOrigin(point.lat, point.lng)) split = sr.getOriginSplit();
            if (split == null || split.distanceToEdge_mm > 50_000) missing = "no walkable street within 50 m";
        }
        if (missing == null) {
            sr.route();
            var transit = net.transitLayer;
            int limit = egress ? 20 * 60 : 35 * 60;
            for (int i = 0; i < transit.getStopCount(); i++) {
                int vertex = transit.streetVertexForStop.get(i);
                if (vertex < 0) continue;
                int seconds = sr.getTravelTimeToVertex(vertex);
                if (seconds <= limit) stops.put(i, seconds);
            }
            if (point.entranceSeconds != null) {
                int stop = transit.indexForStopId.get("rapid-rail-kl:KG18A");
                if (stop < 0) throw new IllegalStateException("Missing Bukit Bintang MRT");
                stops.put(stop, point.entranceSeconds);
            }
        }
        return new Walks(point, sr, split, stops, missing);
    }

    // Each draw is one possible service day, shared across all homes, minutes and transfers.
    // Scheduled feeder departures are never shifted. All frequency rows in these locked feeds
    // have exact_times=0 (or blank). GTFS bands are anchored at the first stop's departure.
    static void realize(TransitLayer transit, List<List<TripSchedule>> templates, int draw) {
        for (int p = 0; p < templates.size(); p++) {
            TripPattern pattern = transit.tripPatterns.get(p);
            var runs = new ArrayList<TripSchedule>();
            for (TripSchedule trip : templates.get(p)) {
                if (trip.headwaySeconds == null) {
                    runs.add(trip);
                    continue;
                }
                for (int b = 0; b < trip.headwaySeconds.length; b++) {
                    int headway = trip.headwaySeconds[b];
                    long seed = 20261209L + 1_000_003L * draw + 31L * trip.tripId.hashCode() + trip.startTimes[b];
                    int phase = new SplittableRandom(seed).nextInt(headway);
                    for (int dep = trip.startTimes[b] + phase; dep < trip.endTimes[b]; dep += headway) {
                        int shift = dep - trip.departures[0];
                        if (dep > END + HORIZON || shift + trip.arrivals[trip.arrivals.length - 1] < START) continue;
                        var run = trip.clone();
                        run.headwaySeconds = null;
                        run.arrivals = Arrays.stream(trip.arrivals).map(a -> a + shift).toArray();
                        run.departures = Arrays.stream(trip.departures).map(d -> d + shift).toArray();
                        runs.add(run);
                    }
                }
            }
            Collections.sort(runs);
            pattern.tripSchedules = runs;
            pattern.hasFrequencies = false;
            pattern.hasSchedules = !runs.isEmpty();
        }
        transit.hasFrequencies = false;
        transit.hasSchedules = true;
        transit.filteredPatternCache = new FilteredPatternCache(transit);
    }

    static Journey directWalk(Walks home, Walks destination) {
        var state = home.router.getState(destination.split);
        if (state == null) return null;
        int seconds = state.getDurationSeconds() + Math.round(destination.split.distanceToEdge_mm / (1000f * SPEED));
        return seconds <= HORIZON ? new Journey(seconds, seconds, 0, List.of()) : null;
    }

    static List<StayKlRouter.Run> activeRuns(TransitLayer transit) {
        var active = transit.getActiveServicesForDate(DATE);
        var runs = new ArrayList<StayKlRouter.Run>();
        for (var pattern : transit.tripPatterns) {
            var info = transit.routes.get(pattern.routeIndex);
            String line = info.route_short_name == null || info.route_short_name.isBlank()
                    ? info.route_long_name : info.route_short_name;
            var pickups = new boolean[pattern.stops.length];
            var dropoffs = new boolean[pattern.stops.length];
            for (int i = 0; i < pickups.length; i++) {
                pickups[i] = pattern.pickups[i] == PickDropType.SCHEDULED;
                dropoffs[i] = pattern.dropoffs[i] == PickDropType.SCHEDULED;
            }
            for (var t : pattern.tripSchedules) {
                if (active.get(t.serviceCode))
                    runs.add(new StayKlRouter.Run(line, pattern.routeId, pattern.stops, t.arrivals, t.departures, pickups, dropoffs));
            }
        }
        return runs;
    }

    static List<List<StayKlRouter.Transfer>> footpaths(TransitLayer transit) {
        var result = new ArrayList<List<StayKlRouter.Transfer>>();
        int mmPerSecond = (int)(SPEED * 1000);
        for (int i = 0; i < transit.getStopCount(); i++) {
            var links = new ArrayList<StayKlRouter.Transfer>();
            links.add(new StayKlRouter.Transfer(i, 0));
            var distances = transit.streetTransfers.get(i);
            for (int j = 0; distances != null && j < distances.size(); j += 2)
                links.add(new StayKlRouter.Transfer(distances.get(j), distances.get(j + 1) / mmPerSecond));
            result.add(links);
        }
        return result;
    }

    static Journey describe(StayKlRouter.Result result, TransitLayer transit) {
        if (result == null) return null;
        var legs = new ArrayList<Leg>();
        int transfer = 0, finalWalk = 0;
        for (var ride = result.ride(); ride != null; ride = ride.next()) {
            var run = ride.run();
            int from = run.stops()[ride.board()], to = run.stops()[ride.alight()];
            legs.add(new Leg(run.line(), run.routeId(), transit.stopNames.get(from).trim(),
                    transit.stopNames.get(to).trim(), transit.stopIdForIndex.get(from), transit.stopIdForIndex.get(to),
                    ride.departure(), run.arrivals()[ride.alight()] - ride.departure(), transfer));
            transfer = ride.onwardWalk();
            if (ride.next() == null) finalWalk = transfer;
        }
        return new Journey(result.seconds(), result.firstWalk(), finalWalk, legs);
    }

    public static void main(String[] args) throws Exception {
        var net = build(Path.of(args[0]));
        var inputs = JSON.readTree(Path.of(args[1]).toFile());
        var homes = places(inputs.get("homes")).stream().map(h -> walk(net, h, false)).toList();
        var destinations = places(inputs.get("destinations")).stream().map(d -> walk(net, d, true)).toList();
        var transit = net.transitLayer;
        var templates = transit.tripPatterns.stream().map(p -> List.copyOf(p.tripSchedules)).toList();
        var transfers = footpaths(transit);
        var observations = new ArrayList<Observation>();
        var missing = new TreeMap<String,String>();
        for (int draw = 0; draw < DRAWS; draw++) {
            realize(transit, templates, draw);
            var runs = activeRuns(transit);
            var routers = new HashMap<String,StayKlRouter>();
            var strictRouters = new HashMap<String,StayKlRouter>();
            for (Walks dest : destinations) {
                if (dest.unknown != null) { missing.put(dest.point.id, dest.unknown); continue; }
                int[] egress = new int[transit.getStopCount()];
                Arrays.fill(egress, StayKlRouter.NEVER);
                dest.stops.forEachEntry((stop, seconds) -> { egress[stop] = seconds; return true; });
                routers.put(dest.point.id, new StayKlRouter(runs, transfers, egress, START, END + HORIZON, request().maxRides, StayKlRouter.BOARD_MARGIN));
                strictRouters.put(dest.point.id, new StayKlRouter(runs, transfers, egress, START, END + HORIZON, request().maxRides, StayKlRouter.BOARD_MARGIN + 1));
            }
            for (Walks home : homes) {
                if (home.unknown != null) { missing.put(home.point.id, home.unknown); continue; }
                int[] stops = home.stops.keys();
                Arrays.sort(stops);
                int[] access = Arrays.stream(stops).map(home.stops::get).toArray();
                var worker = new FastRaptorWorker(transit, request(), home.stops);
                int[][] times = worker.route();
                for (Walks dest : destinations) {
                    if (dest.unknown != null) continue;
                    var direct = directWalk(home, dest);
                    int directSeconds = direct == null ? StayKlRouter.NEVER : direct.seconds;
                    var router = routers.get(dest.point.id);
                    for (int i = 0; i < times.length; i++) {
                        int departure = worker.departureTimeForIteration[i];
                        var best = router.route(departure, HORIZON, directSeconds, stops, access);
                        int reference = directSeconds;
                        var iterator = dest.stops.iterator();
                        while (iterator.hasNext()) {
                            iterator.advance();
                            int time = times[i][iterator.key()];
                            if (time != FastRaptorWorker.UNREACHED)
                                reference = Math.min(reference, time + iterator.value());
                        }
                        var strict = strictRouters.get(dest.point.id).route(departure, HORIZON, directSeconds, stops, access);
                        int control = strict == null ? StayKlRouter.NEVER : strict.seconds();
                        if (control != (reference <= HORIZON ? reference : StayKlRouter.NEVER))
                            throw new IllegalStateException("R5 control mismatch at " + home.point.id + " / " + dest.point.id + " / " + departure + " / " + draw + ": " + control + " vs " + reference);
                        observations.add(new Observation(home.point.id, dest.point.id,
                                (departure - START) / 60, draw, describe(best, transit), reference <= HORIZON ? reference : null));
                    }
                }
            }
        }
        JSON.writeValue(Path.of(args[2]).toFile(), Map.of("draws", DRAWS,
                "missing", missing, "observations", observations));
    }
}
