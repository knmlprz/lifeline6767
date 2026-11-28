"""
LIFELINE: generator DANYCH TESTOWYCH dla frontendu.

Prawdziwe są tylko warstwy Copernicus z paczki Osoby 1 (damage_transport, hazard_extent, ...).
Sieć dróg, miejscowości, usługi i ludność są SZTUCZNE: szkielet dróg wyznaczamy z kształtu
dolin, które zaznaczają szkody CEMS, a miejscowości i liczby ludności są wymyślone.
Na tym sztucznym grafie liczymy jednak prawdziwy algorytm z planu (Access, RV(e), strategia
zachłanna, baseline A i B, test stabilności), żeby pliki miały dokładnie format, jaki mają
dostarczyć Osoby 2-4. Wszystkie pliki wyjściowe mają "mock": true.

Użycie:  python3 tools/make_mock_data.py public/data
Wymaga:  networkx, shapely
"""
import json
import math
import random
import sys
from collections import defaultdict
from datetime import datetime, timezone
from pathlib import Path

import networkx as nx
from shapely.geometry import LineString, Point, shape
from shapely.strtree import STRtree

OUT = Path(sys.argv[1] if len(sys.argv) > 1 else "public/data")
random.seed(7)

THRESHOLD_MIN = 30
SPEED_KMH = {"primary": 50, "secondary": 40, "tertiary": 30}
STATUS_RANK = {"open": 0, "unknown": 1, "likely_closed": 2, "closed": 3}
IMPASSABLE = {"closed", "likely_closed"}

# --- lokalna projekcja metryczna (wystarczy na 20 km) ---------------------------------
LON0, LAT0 = 16.85, 50.31
KX = math.cos(math.radians(LAT0)) * 111320.0
KY = 110540.0


def to_xy(lon, lat):
    return ((lon - LON0) * KX, (lat - LAT0) * KY)


def to_ll(x, y):
    return (round(x / KX + LON0, 6), round(y / KY + LAT0, 6))


def proj_geom(g):
    from shapely.ops import transform
    return transform(lambda x, y, z=None: to_xy(x, y), g)


damage = json.load(open(OUT / "damage_transport.geojson"))["features"]
hazard = json.load(open(OUT / "hazard_extent.geojson"))["features"]
dmg_geoms = [proj_geom(shape(f["geometry"])) for f in damage]
dmg_props = [f["properties"] for f in damage]

# --- 1. punkty szkieletu dolin ----------------------------------------------------------
pts = []
for g in dmg_geoms:
    n = max(1, int(g.length // 60))
    for i in range(n + 1):
        p = g.interpolate(i / n, normalized=True)
        pts.append((p.x, p.y))
for f in hazard:
    c = proj_geom(shape(f["geometry"])).centroid
    pts.append((c.x, c.y))

CELL = 230.0
cells = defaultdict(list)
for x, y in pts:
    cells[(int(x // CELL), int(y // CELL))].append((x, y))
nodes = [(sum(p[0] for p in v) / len(v), sum(p[1] for p in v) / len(v)) for v in cells.values()]

# --- 2. drzewo rozpinające = szkielet dróg ---------------------------------------------
T = nx.Graph()
for i, p in enumerate(nodes):
    T.add_node(i, xy=p)
for i in range(len(nodes)):
    for j in range(i + 1, len(nodes)):
        d = math.dist(nodes[i], nodes[j])
        T.add_edge(i, j, w=d)
T = nx.minimum_spanning_tree(T, weight="w")

# przycinanie krótkich odgałęzień
for _ in range(6):
    leaves = [n for n in T if T.degree(n) == 1]
    for n in leaves:
        (nb,) = list(T.neighbors(n))
        if T.degree(nb) > 2 and T[n][nb]["w"] < 420:
            T.remove_node(n)

# --- 3. status każdej krawędzi drzewa z warstwy szkód ----------------------------------
tree_idx = STRtree(dmg_geoms)
edge_dmg = {}
for u, v in T.edges:
    seg = LineString([T.nodes[u]["xy"], T.nodes[v]["xy"]])
    hits = [int(i) for i in tree_idx.query(seg.buffer(28))]
    hits = [i for i in hits if dmg_geoms[i].distance(seg) < 28]
    # krótkie odcinki CEMS (< 15 m) pomijamy jako szum
    hits = [i for i in hits if dmg_props[i]["length_m"] >= 15]
    # status: liczymy długość uszkodzeń danej klasy przy krawędzi; słabe sygnały -> "unknown"
    lens = defaultdict(float)
    for i in hits:
        lens[dmg_props[i]["lifeline_status"]] += dmg_geoms[i].intersection(seg.buffer(28)).length
    if lens["closed"] >= 35:
        status = "closed"
    elif lens["likely_closed"] >= 70:
        status = "likely_closed"
    elif hits:
        status = "unknown"
    else:
        status = "open"
    edge_dmg[frozenset((u, v))] = (status, hits)

# --- 4. węzeł wyjazdowy (szpital, kierunek Kłodzko) i kotwice miejscowości --------------
xy = lambda n: T.nodes[n]["xy"]
west = min(T.nodes, key=lambda n: xy(n)[0])


def nearest_node(x, y):
    return min(T.nodes, key=lambda n: math.dist(xy(n), (x, y)))


bridge = next(g for g, p in zip(dmg_geoms, dmg_props) if p["name"] == "Tadeusza Kościuszki")
ladek = nearest_node(bridge.centroid.x, bridge.centroid.y)
closed_aoi19 = [g.centroid for g, p in zip(dmg_geoms, dmg_props)
                if p["lifeline_status"] == "closed" and p["source_aoi"] == "AOI19"]
cx = sum(c.x for c in closed_aoi19) / len(closed_aoi19)
cy = sum(c.y for c in closed_aoi19) / len(closed_aoi19)
stronie = nearest_node(cx, cy)

# pozostałe miejscowości: najdalsze punkty wzdłuż drzewa, min. 1,7 km od siebie
dist_tree = dict(nx.all_pairs_dijkstra_path_length(T, weight="w"))
towns_nodes = [ladek, stronie]
candidates = [n for n in T.nodes if n != west]
while len(towns_nodes) < 14:
    best = max(candidates, key=lambda n: min(dist_tree[n][t] for t in towns_nodes))
    if min(dist_tree[best][t] for t in towns_nodes) < 1700:
        break
    candidates.remove(best)
    if min(math.dist(xy(best), xy(t)) for t in towns_nodes) < 1300:
        continue
    towns_nodes.append(best)

# --- 5. klasy dróg: pień = ścieżka wyjazd -> Lądek -> Stronie ---------------------------
trunk = set()
for a, b in [(west, ladek), (ladek, stronie)]:
    p = nx.shortest_path(T, a, b, weight="w")
    trunk |= {frozenset(e) for e in zip(p, p[1:])}
deg3 = {n for n in T if T.degree(n) >= 3}
secondary = set()
for t in towns_nodes:
    p = nx.shortest_path(T, stronie, t, weight="w")
    for e in zip(p, p[1:]):
        if frozenset(e) not in trunk and dist_tree[stronie][e[0]] < 4500:
            secondary.add(frozenset(e))


def road_class(e):
    return "primary" if e in trunk else "secondary" if e in secondary else "tertiary"


# --- 6. kompresja: drogi (ways) między skrzyżowaniami/miejscowościami, w nich ciągi statusu
service_nodes = {west}
major = deg3 | set(towns_nodes) | service_nodes | {n for n in T if T.degree(n) == 1}

G = nx.Graph()
roads = []
seen = set()
eid = 0
way_edges = defaultdict(list)


def chaikin(coords, it=2):
    for _ in range(it):
        if len(coords) < 3:
            return coords
        out = [coords[0]]
        for a, b in zip(coords, coords[1:]):
            out.append((0.75 * a[0] + 0.25 * b[0], 0.75 * a[1] + 0.25 * b[1]))
            out.append((0.25 * a[0] + 0.75 * b[0], 0.25 * a[1] + 0.75 * b[1]))
        out.append(coords[-1])
        coords = out
    return coords


wid = 0
for s0 in sorted(major):
    for m in sorted(T.neighbors(s0)):
        if frozenset((s0, m)) in seen:
            continue
        chain = [s0, m]
        seen.add(frozenset((s0, m)))
        while chain[-1] not in major:
            nxt = [k for k in T.neighbors(chain[-1]) if k != chain[-2]][0]
            seen.add(frozenset((chain[-1], nxt)))
            chain.append(nxt)
        way_id = f"W{wid:02d}"
        wid += 1
        # podział drogi na ciągi o jednym statusie i klasie
        runs, cur = [], [chain[0]]
        for a, b in zip(chain, chain[1:]):
            key = (edge_dmg[frozenset((a, b))][0], road_class(frozenset((a, b))))
            if len(cur) > 1 and key != runs_key:
                runs.append((runs_key, cur))
                cur = [a]
            runs_key = key
            cur.append(b)
        runs.append((runs_key, cur))
        for (status, rc), run in runs:
            es = [frozenset(e) for e in zip(run, run[1:])]
            fids = sorted({dmg_props[i]["feature_id"] for e in es for i in edge_dmg[e][1]})
            length = sum(T.edges[tuple(e)]["w"] for e in es)
            tt = length / (SPEED_KMH[rc] / 3.6)
            edge_id = f"E{eid:03d}"
            eid += 1
            coords = chaikin([xy(n) for n in run])
            G.add_edge(run[0], run[-1], edge_id=edge_id, status=status, tt=tt, length=length,
                       feature_ids=fids if status != "open" else [], road_class=rc, way_id=way_id)
            way_edges[way_id].append(edge_id)
            roads.append({
                "type": "Feature",
                "geometry": {"type": "LineString", "coordinates": [to_ll(*c) for c in coords]},
                "properties": {
                    "edge_id": edge_id, "way_id": way_id, "status": status, "road_class": rc,
                    "feature_ids": fids if status != "open" else [],
                    "length_m": round(length), "travel_time_s": round(tt),
                    "u": int(run[0]), "v": int(run[-1]),
                },
            })

# --- 7. miejscowości i usługi (wymyślone) ----------------------------------------------
town_ids = {}
towns = []
pops = [5400, 5200] + [random.choice([180, 260, 340, 420, 560, 710, 890, 1150]) for _ in towns_nodes[2:]]
for i, (n, pop) in enumerate(zip(towns_nodes, pops)):
    tid = f"T{i:02d}"
    town_ids[n] = tid
    name = ("Lądek-Zdrój (test)" if n == ladek else "Stronie Śląskie (test)" if n == stronie
            else f"Village {chr(63 + i)}")
    towns.append({"type": "Feature", "geometry": {"type": "Point", "coordinates": to_ll(*xy(n))},
                  "properties": {"town_id": tid, "name": name, "population": pop, "node": int(n)}})

aid_village = max(towns_nodes[2:], key=lambda n: dist_tree[stronie][n] if xy(n)[1] < xy(stronie)[1] else -1)
services_def = [
    ("S0", "Hospital, Kłodzko direction (test)", "hospital", west),
    ("S1", "Aid point Lądek-Zdrój (test)", "aid_point", ladek),
    ("S2", "Aid point Stronie Śląskie (test)", "aid_point", stronie),
    ("S3", "Fire station (test)", "fire_station", stronie),
    ("S4", "Shelter (test)", "shelter", aid_village),
]
services = []
for sid, name, typ, n in services_def:
    x, y = xy(n)
    off = {"S3": (-60, -150), "S1": (-150, -110), "S2": (-170, 40), "S4": (-150, 0)}.get(sid, (0, 0))
    services.append({"type": "Feature", "geometry": {"type": "Point", "coordinates": to_ll(x + off[0], y + off[1])},
                     "properties": {"service_id": sid, "name": name, "type": typ, "node": int(n),
                                    "essential": typ in ("hospital", "aid_point")}})
access_sources = [n for sid, _, typ, n in services_def if typ in ("hospital", "aid_point")]
BASE = west  # baza służb: wjazd od strony Kłodzka

# --- 8. algorytm ------------------------------------------------------------------------
pop_of = {n: p for n, p in zip(towns_nodes, pops)}


def passable_graph(closed_eids):
    H = nx.Graph()
    H.add_nodes_from(G.nodes)
    for u, v, d in G.edges(data=True):
        if d["edge_id"] not in closed_eids:
            H.add_edge(u, v, tt=d["tt"])
    return H


def access(closed_eids):
    H = passable_graph(closed_eids)
    dist = nx.multi_source_dijkstra_path_length(H, access_sources, weight="tt")
    return {n for n in towns_nodes if dist.get(n, 1e9) <= THRESHOLD_MIN * 60}


def unreachable_facilities(closed_eids):
    H = passable_graph(closed_eids)
    reach = nx.node_connected_component(H, BASE)
    return [sid for sid, _, typ, n in services_def if sid != "S0" and n not in reach]


eid_status = {d["edge_id"]: d["status"] for _, _, d in G.edges(data=True)}
edge_by_id = {d["edge_id"]: (u, v, d) for u, v, d in G.edges(data=True)}
event_closed = {e for e, s in eid_status.items() if s in IMPASSABLE}

before = access(set())
after = access(event_closed)
cut_off = before - after
total_pop = sum(pops)


def tids(nodes_):
    return sorted(town_ids[n] for n in nodes_)


# naprawa = cała droga (way) między skrzyżowaniami / miejscowościami: wszystkie jej
# nieprzejezdne ciągi naprawiamy razem. Pojedynczy odcinek w dolinie zwykle nic nie daje,
# bo za nim leży kolejna przerwa (uszkodzenia w szeregu) -> RV(e) = 0.
def way_closed_edges(way_id, closed):
    return {e for e in way_edges[way_id] if e in closed}


repairs = {}
for way_id in sorted(way_edges):
    es = sorted(way_closed_edges(way_id, event_closed))
    if not es:
        continue
    fids = sorted({f for e in es for f in edge_by_id[e][2]["feature_ids"]})
    fset = set(fids)
    names = [p["name"] for p in dmg_props if p["feature_id"] in fset and p["name"] != "Unknown"]
    types = {p["transport_type"] for p in dmg_props if p["feature_id"] in fset}
    kind = "bridge" if "bridge" in types else "road"
    name = max(sorted(set(names)), key=names.count) if names else None
    statuses = [edge_by_id[e][2]["status"] for e in es]
    worst = max(statuses, key=lambda x: STATUS_RANK[x])
    rc = min((edge_by_id[e][2]["road_class"] for e in way_edges[way_id]), key=lambda c: ["primary", "secondary", "tertiary"].index(c))
    length = sum(edge_by_id[e][2]["length"] for e in es)
    if kind == "bridge":
        label = f"Bridge, {name}" if name else "Bridge"
    else:
        mid = edge_by_id[es[len(es) // 2]]
        near = min(towns_nodes, key=lambda t: math.dist(xy(t), xy(mid[0])))
        near_name = next(f["properties"]["name"] for f in towns if f["properties"]["node"] == near).replace(" (test)", "")
        kind_name = {"primary": "Main road", "secondary": "Road", "tertiary": "Local road"}[rc]
        label = f"{name} street, {near_name}" if name else f"{kind_name} near {near_name}"
    repairs[way_id] = {"repair_id": f"R-{way_id}", "label": label, "transport_type": kind,
                       "lifeline_status": worst, "edge_ids": es, "feature_ids": fids,
                       "length_m": round(length), "road_class": rc}
rid_to_way = {r["repair_id"]: w for w, r in repairs.items()}


def pop_sum(ns):
    return sum(pop_of[n] for n in ns)


def rv(closed, w):
    return pop_sum(access(closed - way_closed_edges(w, closed))) - pop_sum(access(closed))


for w in repairs:
    repairs[w]["people_reconnected"] = rv(event_closed, w)

H_full = passable_graph(set())
base_dist = nx.single_source_dijkstra_path_length(H_full, BASE, weight="tt")


def way_dist(w):
    return min(min(base_dist[edge_by_id[e][0]], base_dist[edge_by_id[e][1]]) for e in repairs[w]["edge_ids"])


CLASS_RANK = {"primary": 0, "secondary": 1, "tertiary": 2}
order_nearest = sorted(repairs, key=way_dist)
order_largest = sorted(repairs, key=lambda w: (CLASS_RANK[repairs[w]["road_class"]], -repairs[w]["length_m"]))


def open_ways(closed):
    return [w for w in repairs if way_closed_edges(w, closed)]


def greedy_next(closed):
    best, best_v = None, 0
    for w in open_ways(closed):
        v = rv(closed, w)
        if v > best_v:
            best, best_v = w, v
    if best is None:  # wciąż szeregowo: najlepsza para dróg, bierzemy jej bliższy element
        ws = open_ways(closed)
        base_pop = pop_sum(access(closed))
        for i, a in enumerate(ws):
            for b in ws[i + 1:]:
                v = pop_sum(access(closed - way_closed_edges(a, closed) - way_closed_edges(b, closed))) - base_pop
                if v > best_v:
                    best, best_v = min((a, b), key=way_dist), v
    return best


def reconnected_edges(prev_access, new_access, closed):
    H = passable_graph(closed)
    out = set()
    for n in new_access - prev_access:
        _, path = nx.multi_source_dijkstra(H, access_sources, target=n, weight="tt")
        for a, b in zip(path, path[1:]):
            out.add(G.edges[a, b]["edge_id"])
    return sorted(out)


def run_strategy(order_fn, k_max):
    closed = set(event_closed)
    acc = after
    steps = []
    cum = 0
    for k in range(1, k_max + 1):
        w = order_fn(closed)
        if w is None:
            break
        closed = closed - way_closed_edges(w, closed)
        new_acc = access(closed)
        gained = pop_sum(new_acc) - pop_sum(acc)
        cum += gained
        steps.append({
            "k": k, "repair_id": repairs[w]["repair_id"], "people_reconnected": gained,
            "cumulative_reconnected": cum,
            "cut_off_town_ids": tids(before - new_acc),
            "facilities_unreachable_ids": unreachable_facilities(closed),
            "reconnected_town_ids": tids(new_acc - acc),
            "reconnected_edge_ids": reconnected_edges(acc, new_acc, closed),
        })
        acc = new_acc
        if not (before - acc):
            break
    return steps


lifeline = run_strategy(greedy_next, 12)
K = max(3, len(lifeline))


def ordered(order):
    def fn(closed):
        return next((w for w in order if way_closed_edges(w, closed)), None)
    return fn


nearest = run_strategy(ordered(order_nearest), K)
largest = run_strategy(ordered(order_largest), K)

# --- 9. test stabilności (Monte Carlo po niepewnych krawędziach) -----------------------
top0 = lifeline[0]["repair_id"] if lifeline else None
P_CLOSED = {"likely_closed": 0.8, "unknown": 0.15}
runs, same = 120, 0
for _ in range(runs):
    closed = {e for e, s in eid_status.items()
              if s == "closed" or (s in P_CLOSED and random.random() < P_CLOSED[s])}
    cands = [w for w in way_edges if way_closed_edges(w, closed) and w in repairs]
    if not cands:
        continue
    best = max(cands, key=lambda w: rv(closed, w))
    same += repairs[best]["repair_id"] == top0

ranked = sorted(repairs.values(), key=lambda r: -r["people_reconnected"])
for i, r in enumerate(ranked, 1):
    r["rank"] = i

results = {
    "schema_version": 1,
    "mock": True,
    "mock_note": "Test data: road network, towns, population and services are synthetic. Only Copernicus layers are real.",
    "event": "EMSR756",
    "generated_at": datetime.now(timezone.utc).isoformat(timespec="seconds"),
    "params": {
        "threshold_min": THRESHOLD_MIN,
        "impassable_statuses": sorted(IMPASSABLE),
        "unknown_policy": "open",
        "access_service_types": ["hospital", "aid_point"],
        "response_base_service_id": "S0",
    },
    "headline": {
        "population_total": total_pop,
        "people_cut_off": pop_sum(cut_off),
        "facilities_unreachable": len(unreachable_facilities(event_closed)),
        "facilities_total": len(services_def) - 1,
        "best_first_repair": {"repair_id": top0, "people_reconnected": lifeline[0]["people_reconnected"]} if lifeline else None,
    },
    "baseline": {"no_access_town_ids": tids(set(towns_nodes) - before)},
    "event_state": {
        "closed_edge_ids": sorted(event_closed),
        "cut_off_town_ids": tids(cut_off),
        "facilities_unreachable_ids": unreachable_facilities(event_closed),
    },
    "repairs": ranked,
    "strategies": {
        "lifeline": {"label": "LIFELINE", "description": "Most people regain access first", "steps": lifeline},
        "nearest": {"label": "Nearest damage", "description": "Closest damage to the response base first", "steps": nearest},
        "largest_road": {"label": "Largest road", "description": "Highest road class first", "steps": largest},
    },
    "stability": {
        "runs": runs,
        "top_repair_share": round(same / runs, 2),
        "assumptions": {"likely_closed_p_closed": 0.8, "unknown_p_closed": 0.15},
    },
}


def fc(features):
    return {"type": "FeatureCollection", "mock": True, "features": features}


json.dump(fc(roads), open(OUT / "roads.geojson", "w"), ensure_ascii=False)
json.dump(fc(towns), open(OUT / "towns.geojson", "w"), ensure_ascii=False)
json.dump(fc(services), open(OUT / "services.geojson", "w"), ensure_ascii=False)
json.dump(results, open(OUT / "results.json", "w"), ensure_ascii=False, indent=1)

print(f"tree nodes {T.number_of_nodes()}, graph edges {G.number_of_edges()}, closed {len(event_closed)}")
print(f"towns {len(towns)}, pop {total_pop}, before {pop_sum(before)}, cut off {pop_sum(cut_off)} in {len(cut_off)} towns")
print("headline", results["headline"])
for name, st in results["strategies"].items():
    print(name, [s["cumulative_reconnected"] for s in st["steps"]])
print("stability", results["stability"]["top_repair_share"])
print("top repairs", [(r["label"], r["people_reconnected"]) for r in ranked[:5]])
