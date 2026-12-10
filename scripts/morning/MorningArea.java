import com.conveyal.r5.transit.TripSchedule;
import java.nio.file.Files;
import java.nio.file.Path;
import java.util.*;

/** Sample the same home-to-work timetable search on the KL walking extract. */
class MorningArea {
    static final double WEST = 101.58, SOUTH = 3.085, STEP = 0.0025;
    static final int COLS = 84, ROWS = 52, CELLS = COLS * ROWS;
    static final int MINUTES = (MorningPilot.END - MorningPilot.START) / 60 + 1;
    static final int MISSING = 255;
    record Access(int[] stops, int[] walk, int[] direct) {}
    record Workplace(String id, double lng, double lat) {}

    // An unknown or over-horizon draw sorts above every modelled journey.
    // Store the first whole-minute slider limit that admits the median.
    static byte threshold(short[] times, int start, int count) {
        Arrays.sort(times, start, start + count);
        int lo = times[start + (count - 1) / 2], hi = times[start + count / 2];
        return (byte)(hi > MorningPilot.HORIZON ? MISSING : (lo + hi + 119) / 120);
    }

    public static void main(String[] args) throws Exception {
        var net = MorningPilot.build(Path.of(args[0]));
        var input = MorningPilot.JSON.readTree(Path.of(args[1]).toFile());
        var dests = MorningPilot.places(input.get("destinations")).stream()
                .map(p -> MorningPilot.walk(net, p, true)).toList();
        var access = new Access[CELLS];
        for (int cell = 0; cell < CELLS; cell++) {
            double lat = SOUTH + (cell / COLS + .5) * STEP;
            double lng = WEST + (cell % COLS + .5) * STEP;
            var origin = new MorningPilot.Place("cell", lat, lng, null, null);
            var walk = MorningPilot.walk(net, origin, false);
            if (walk.unknown() != null) continue;
            int[] stops = walk.stops().keys();
            Arrays.sort(stops);
            int[] costs = Arrays.stream(stops).map(walk.stops()::get).toArray();
            int[] direct = new int[dests.size()];
            for (int d = 0; d < direct.length; d++) {
                if (dests.get(d).unknown() != null) throw new IllegalArgumentException("Unlinked workplace");
                var trip = MorningPilot.directWalk(walk, dests.get(d));
                direct[d] = trip == null ? StayKlRouter.NEVER : trip.seconds();
            }
            access[cell] = new Access(stops, costs, direct);
            if (cell % 150 == 0) System.out.println("Area street sample " + cell + "/" + CELLS);
        }

        var transit = net.transitLayer;
        List<List<TripSchedule>> templates = transit.tripPatterns.stream().map(p -> List.copyOf(p.tripSchedules)).toList();
        var transfers = MorningPilot.footpaths(transit);
        int draws = MorningPilot.DRAWS, perCell = MINUTES * draws;
        var durations = new short[dests.size()][CELLS][perCell];
        for (int draw = 0; draw < draws; draw++) {
            MorningPilot.realize(transit, templates, draw);
            var runs = MorningPilot.activeRuns(transit);
            for (int d = 0; d < dests.size(); d++) {
                int[] egress = new int[transit.getStopCount()];
                Arrays.fill(egress, StayKlRouter.NEVER);
                dests.get(d).stops().forEachEntry((stop, seconds) -> { egress[stop] = seconds; return true; });
                var router = new StayKlRouter(runs, transfers, egress, MorningPilot.START,
                        MorningPilot.END + MorningPilot.HORIZON, MorningPilot.request().maxRides, StayKlRouter.BOARD_MARGIN);
                for (int cell = 0; cell < CELLS; cell++) {
                    var a = access[cell];
                    if (a == null) continue;
                    for (int minute = 0; minute < MINUTES; minute++) {
                        var trip = router.route(MorningPilot.START + 60 * minute, MorningPilot.HORIZON,
                                a.direct[d], a.stops, a.walk);
                        durations[d][cell][minute * draws + draw] = trip == null ? Short.MAX_VALUE : (short)trip.seconds();
                    }
                }
            }
        }
        // One byte per cell per frame: whole window, then each individual minute.
        var output = Path.of(args[2]);
        for (int d = 0; d < dests.size(); d++) {
            var frames = new byte[CELLS * (MINUTES + 1)];
            Arrays.fill(frames, (byte)MISSING);
            for (int cell = 0; cell < CELLS; cell++) {
                if (access[cell] == null) continue;
                var times = durations[d][cell];
                for (int i = 0; i < MINUTES; i++)
                    frames[(i + 1) * CELLS + cell] = threshold(times, i * draws, draws);
                frames[cell] = threshold(times, 0, perCell);
            }
            Files.write(output.resolve(dests.get(d).point().id() + ".bin"), frames);
        }
        var manifest = new TreeMap<String,Object>();
        manifest.put("version", 1); manifest.put("serviceDate", MorningPilot.DATE.toString());
        manifest.put("west", WEST); manifest.put("south", SOUTH); manifest.put("step", STEP);
        manifest.put("cols", COLS); manifest.put("rows", ROWS); manifest.put("frames", MINUTES + 1);
        manifest.put("destinations", dests.stream().map(d -> new Workplace(
                d.point().id(), d.point().lng(), d.point().lat())).toList());
        MorningPilot.JSON.writeValue(output.resolve("grid.json").toFile(), manifest);
    }
}
