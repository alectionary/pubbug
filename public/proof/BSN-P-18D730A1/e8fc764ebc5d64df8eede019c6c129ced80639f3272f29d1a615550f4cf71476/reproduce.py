import base64, collections, zlib
packed = "eNrtlDuyJTkIRP1ZhZYgfhLY7XfM/lczSerd2/60i1EVJ1SSgCSpX0tu2RLb959fS86OJeHeXPssEctmiVyyTcjHmvWtY88W+7NHe93vXS69O3bi2SBzX3b4FUFMo9cu1oJfc2NH9QnVFcl9aT8Uclbc87nvkcuK6KzD7EOnv/bNgQweSWzHK7oO3VFLcC9rLeTuu1nN7lI5rPtI9n7WZ3ujMKU2e8u6DG21FRVI8XrDduPRvLnSOqiL9g5nAq4Q1YqBRJEEU0EUpaCqikTSn6BHlujp9TJpPZnTVWjup4PrtY0zQQ4By2Vf+sZ+8RqJVYwoVYrlZCaauPK80lpnMeUe9epX80XU62zJuWeZsGLxwEkpVmm6TnIVueAObz7hC+559UI09+Sq4Kkn3/2WI6et8uSui9jxw9ntOcwpWxUjXzjuskjTc5FTcEcUG9W5Jnx4lXEOOg8VKUmptySbddkqYaZa67IHB425NP7JWEc6+1Oog4Y+SCaktcpUPEnaK0s+a9SGa7fzR4PgjfpSfIkGglycHhouu+f0ClrZ5qvN5iJjhSTdfwwMVKMw8EwfJWftj10gvSzbz1oKD0tZ7yn0uba8JmKw7FnOTyAC2+WB5ewwefSncRciPqpQhGcz0SXoZn+QZ8xXbhYPuS6nuq6uKz/W6omj2Akv5Gs6XI3E9DPs8v0VcAQtbneXPe7JaMUUDVZ6rkfoOcpxt/MrZlf6pY8R0nnnqR59/YSErzkS3nOqFKXwp0rGqrPhLPome9TdyAKvpsv3D2AcDTNXZMy24u/Rf8q737S1zexZG3oL5pKcvY6G/6bzn/2Hh4eHh4eHh4eHh4eHh4eHh4eHh4eHh/8f/zs8PDw8PDw8PDw8PDw8PDw8PDw8PDw8/Lf8H+ZSYI8="
rows = zlib.decompress(base64.b64decode(packed)).decode().splitlines()
counts = collections.Counter()
for row in rows:
    group, width, height = row.split()
    label = dict(C="COVID", N="No finding", P="Pneumonia")[group]
    counts[label, (int(width), int(height)) == (1024, 1024)] += 1
for label in ("COVID", "Pneumonia", "No finding"):
    print(label, "at 1024 by 1024:", counts[label, True], "other:", counts[label, False])
assert len(rows) == 1125 and counts["COVID", False] == 125
assert counts["Pneumonia", True] == counts["No finding", True] == 500
print("COVID versus rest:", sum(n for (label, standard), n in counts.items() if standard == (label != "COVID")), "of", len(rows))
