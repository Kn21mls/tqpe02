"""Which menu second each film frame shows: 24 a second while the camera moves, 6 while it holds."""
END = 9.8


def film_times():
    out, t = [], 0.
    while t < END - 1e-6:
        out.append(round(t, 4))
        t += 1 / (24 if t < 4.75 or 6.95 <= t < 8.8 else 6)
    return out + [END]


# Where the menu rests (`beats` in landing-flight.js).
RESTS = 0, 5.3, 6.98, 8.5, 9.8


def arrival(times):
    """Order in which frames travel: every resting place, a sparse pass over the
    whole flight so any scroll has something to show, then the rest in turn."""
    nearest = lambda t: min(range(len(times)), key=lambda i: abs(times[i] - t))
    sparse = [nearest(step * .3) for step in range(round(times[-1] / .3) + 1)]
    return list(dict.fromkeys([*map(nearest, RESTS), *sparse, *range(len(times))]))
