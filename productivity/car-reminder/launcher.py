"""PyInstaller entry point; source entry is python -m car_care_reminder."""
from car_care_reminder.cli import main

if __name__ == "__main__":
    raise SystemExit(main())
