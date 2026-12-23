"""Which menu second each film frame shows: 24 a second while the camera moves, 6 while it holds."""
END = 9.8


def film_times():
    out, t = [], 0.
    while t < END - 1e-6:
        out.append(round(t, 4))
        t += 1 / (24 if t < 4.75 or 6.95 <= t < 8.8 else 6)
    return out + [END]
