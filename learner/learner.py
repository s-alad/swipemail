import os

import psycopg
from pgvector.psycopg import register_vector

with psycopg.connect(os.environ["DATABASE_URL"], autocommit=True) as db:
    register_vector(db)
    db.execute("listen learn")
    print("learner ready", flush=True)
    for note in db.notifies():
        print("learn", note.payload, flush=True)
