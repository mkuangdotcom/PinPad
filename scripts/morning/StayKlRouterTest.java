import java.util.Arrays;
import java.util.List;

/** Forward exhaustive enumeration on a tiny network, independent of destination profiles. */
class StayKlRouterTest {
    static final int NEVER = Integer.MAX_VALUE;

    static StayKlRouter.Run run(String id, int[] stops, int[] times, boolean[] pickup, boolean[] drop) {
        return new StayKlRouter.Run(id, id, stops, times, times, pickup, drop);
    }

    static int exhaustive(int stop, int ready, int remaining, int[] egress,
                          List<StayKlRouter.Run> runs, List<List<StayKlRouter.Transfer>> transfers) {
        int best = NEVER;
        for (var r : runs) {
            for (int i = 0; i < r.stops().length; i++) {
                if (r.stops()[i] != stop || !r.pickup()[i] || r.departures()[i] < ready + 60) continue;
                for (int j = i + 1; j < r.stops().length; j++) {
                    if (!r.dropOff()[j]) continue;
                    int to = r.stops()[j], at = r.arrivals()[j];
                    if (egress[to] != NEVER) best = Math.min(best, at + egress[to]);
                    if (remaining > 1) for (var t : transfers.get(to))
                        best = Math.min(best, exhaustive(t.to(), at + t.seconds(), remaining - 1, egress, runs, transfers));
                }
            }
        }
        return best;
    }

    public static void main(String[] args) {
        boolean[] yes = {true, true};
        var runs = List.of(
            run("slow", new int[]{0,1}, new int[]{100,230}, yes, yes),
            run("fast", new int[]{0,1}, new int[]{110,200}, yes, yes),
            run("feeder", new int[]{2,3}, new int[]{275,330}, yes, yes),
            run("late feeder", new int[]{2,3}, new int[]{400,510}, yes, yes),
            run("express", new int[]{0,3}, new int[]{145,430}, yes, yes),
            run("pickup restricted", new int[]{0,3}, new int[]{170,180}, new boolean[]{false,true}, yes),
            run("dropoff restricted", new int[]{0,3}, new int[]{171,181}, yes, new boolean[]{true,false}),
            run("loop", new int[]{2,1,2,3}, new int[]{580,610,645,710},
                new boolean[]{true,true,true,true}, new boolean[]{true,true,true,true}));
        var transfers = List.of(List.<StayKlRouter.Transfer>of(), List.of(new StayKlRouter.Transfer(2, 15)),
                               List.<StayKlRouter.Transfer>of(), List.<StayKlRouter.Transfer>of());
        int[] egress = {NEVER, NEVER, NEVER, 10};
        for (int rides = 1; rides <= 3; rides++) {
            var router = new StayKlRouter(runs, transfers, egress, 0, 900, rides, 60);
            for (int home = 0; home < 4; home++) for (int departure = 0; departure <= 180; departure++) {
                for (int direct : new int[]{NEVER, 299}) {
                    int answer = exhaustive(home, departure + 5, rides, egress, runs, transfers);
                    int expected = Math.min(direct, answer == NEVER ? NEVER : answer - departure);
                    var trip = router.route(departure, 600, direct, new int[]{home}, new int[]{5});
                    int actual = trip == null ? NEVER : trip.seconds();
                    if (actual != (expected > 600 ? NEVER : expected))
                        throw new AssertionError("Forward oracle differs at " + Arrays.asList(rides, home, departure, direct));
                }
            }
        }
        System.out.println("StayKL profiles match exhaustive forward paths on 4,344 cases.");
    }
}
