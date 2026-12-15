"""Server-only account operations. No user-facing endpoint can create a payment."""

from argparse import ArgumentParser
from datetime import datetime, timezone
import time

from .store import NETWORKS, archive_path, confirm_payment, connect, database_path, initialize, iso, profile, revoke


def main():
    parser = ArgumentParser(description="Atlas private archive accounts")
    commands = parser.add_subparsers(dest="action", required=True)
    commands.add_parser("init")
    show = commands.add_parser("status")
    show.add_argument("email")
    confirm = commands.add_parser("confirm-payment")
    confirm.add_argument("account")
    confirm.add_argument("--email", required=True)
    confirm.add_argument("--reference", required=True)
    # Make the operator choose a term explicitly. Omitting the date must never
    # silently grant permanent access.
    validity = confirm.add_mutually_exclusive_group(required=True)
    validity.add_argument("--until", help="Exclusive UTC end, YYYY-MM-DDTHH:MM:SSZ")
    validity.add_argument("--no-expiry", action="store_true")
    disable = commands.add_parser("revoke")
    disable.add_argument("account")
    for command in (confirm, disable):
        command.add_argument("--network", choices=(*NETWORKS, "both"), required=True)
    args = parser.parse_args()
    path = database_path()
    if args.action == "init":
        initialize(path, archive_path())
        print("Initialized", path)
        return
    if not path.is_file():
        parser.error("Run python -m access init first")
    try:
        with connect(path) as db:
            if args.action == "status":
                row = db.execute("SELECT id,email FROM accounts WHERE email=?", (args.email.strip().lower(),)).fetchone()
                if not row:
                    parser.error("Account not found")
                print(profile(db, row, int(time.time())))
                for p in db.execute("SELECT * FROM payments WHERE account=? ORDER BY confirmed_at DESC", (row["id"],)):
                    print(p["network"], p["reference"], "confirmed", iso(p["confirmed_at"]), "until", iso(p["expires_at"]),
                          "revoked", iso(p["revoked_at"]))
            elif args.action == "confirm-payment":
                expires = None
                if args.until is not None:
                    expires = int(datetime.strptime(args.until, "%Y-%m-%dT%H:%M:%SZ")
                                  .replace(tzinfo=timezone.utc).timestamp())
                changed = confirm_payment(db, args.account, args.email, args.reference, args.network, expires)
                print("Payment recorded" if changed else "Already recorded", args.account, args.network)
            elif args.action == "revoke":
                revoke(db, args.account, args.network)
                print("Revoked download access", args.account, args.network)
    except ValueError as exc:
        parser.error(str(exc))


if __name__ == "__main__":
    main()
