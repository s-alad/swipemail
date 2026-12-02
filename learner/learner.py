import os
import warnings
from collections import Counter
from itertools import batched

import numpy as np
import psycopg
from pgvector.psycopg import register_vector
from psycopg.rows import namedtuple_row
from scipy.sparse import hstack
from sklearn.dummy import DummyClassifier
from sklearn.feature_extraction import DictVectorizer
from sklearn.linear_model import LogisticRegression
from sklearn.model_selection import StratifiedKFold
from sklearn.preprocessing import StandardScaler

warnings.filterwarnings("ignore", "The least populated class")

flags = {"UNREAD", "STARRED", "IMPORTANT"}

read = """
    select e.id, e."from" as sender, e.domain, e.list, e.labels, e.attachments, e.replied, e.embedding,
        ln(1 + greatest(extract(epoch from now() - e.date), 0) / 86400)::float8 as age,
        s.action, s.folders, s.cleanup_id as cleanup
    from email e
    left join lateral (
        select action, folders, cleanup_id from swipe
        where user_id = e.user_id and email_id = e.id and action <> 'unsubscribe'
        order by id desc limit 1
    ) s on true
    where e.user_id = %s::text and e.embedding is not null"""

write = """
    update email set guess = v.guess, sure = v.sure
    from unnest(%s::text[], %s::text[], %s::real[]) as v (id, guess, sure)
    where email.user_id = %s and email.id = v.id"""


def learn(db, user):
    mails = db.cursor(row_factory=namedtuple_row).execute(read, [user], binary=True).fetchall()
    swiped = [mail for mail in mails if mail.action and not mail.cleanup]
    known = swiped + [mail for mail in mails if not mail.action and "INBOX" not in mail.labels]
    inbox = [mail for mail in mails if not mail.action and "INBOX" in mail.labels]
    if not known:
        return
    names = DictVectorizer().fit(map(traits, known))
    scale = StandardScaler().fit(vectors(known))

    def table(some):
        return hstack([scale.transform(vectors(some)), names.transform(map(traits, some))]).tocsr()

    x, y = table(known), np.array([answer(mail) for mail in known])
    rows = np.arange(len(known))
    plans = [rows] if len(swiped) in (0, len(known)) else [rows, rows[: len(swiped)]]
    tests, used = max(((test(x, y, len(swiped), plan), plan) for plan in plans), key=lambda pair: hits(pair[0]))
    fit, found = model(x[used], y[used]), lines(tests)
    for part in batched(inbox, 5000):
        odds = fit.predict_proba(table(part))
        guess = fit.classes_[odds.argmax(1)].tolist()
        sures = [sure(found, *pair) for pair in zip(guess, odds.max(1))]
        db.execute(write, [[mail.id for mail in part], guess, sures, user])
    print(f"learn {user}: {hits(tests)} of {len(tests)} right, {len(inbox)} guessed", flush=True)


def test(x, y, count, plan):
    folds = min(5, max(Counter(y[:count]).values(), default=0))
    if folds < 2:
        return []
    tests = []
    for _, held in StratifiedKFold(folds, shuffle=True, random_state=0).split(y[:count], y[:count]):
        rows = np.setdiff1d(plan, held)
        if len(set(y[rows])) < 2:
            continue
        fit = model(x[rows], y[rows])
        odds = fit.predict_proba(x[held])
        guess = fit.classes_[odds.argmax(1)]
        tests += zip(guess, odds.max(1), guess == y[held])
    return tests


def model(x, y):
    return (LogisticRegression(max_iter=1000) if len(set(y)) > 1 else DummyClassifier()).fit(x, y)


def hits(tests):
    return sum(right for *_, right in tests)


def lines(tests):
    found = {}
    for guess in {guess for guess, *_ in tests}:
        odds, right = np.array(sorted((odds, right) for name, odds, right in tests if name == guess)).T
        rate = right[::-1].cumsum()[::-1] / (len(odds) - np.arange(len(odds)) + 1)
        found[guess] = odds, np.maximum.accumulate(rate)
    return found


def sure(found, guess, odds):
    seen, rate = found.get(guess, ([], []))
    at = np.searchsorted(seen, odds, side="right") - 1
    return float(rate[at]) if at >= 0 else 0.0


def answer(mail):
    if mail.action:
        return ",".join(sorted(mail.folders)) if mail.action == "folder" else mail.action
    folders = sorted(label for label in mail.labels if label.startswith("Label_"))
    return "delete" if "TRASH" in mail.labels else ",".join(folders) or "archive"


def traits(mail):
    return {
        "sender": mail.sender,
        "domain": mail.domain,
        "list": mail.list or "",
        "attachments": bool(mail.attachments),
        "replied": mail.replied,
        "age": mail.age,
        **{label: True for label in mail.labels if label in flags or label.startswith("CATEGORY_")},
    }


def vectors(some):
    return np.array([mail.embedding.to_numpy() for mail in some], dtype=np.float32)


with psycopg.connect(os.environ["DATABASE_URL"], autocommit=True) as db:
    register_vector(db)
    db.execute("listen learn")
    users = {user for (user,) in db.execute("select distinct user_id from email where embedding is not null")}
    print("learner ready", flush=True)
    while True:
        for user in users:
            learn(db, user)
        users = {note.payload for note in db.notifies(stop_after=1)} | {note.payload for note in db.notifies(timeout=0)}
