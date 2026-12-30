"""Opt-in server profile for the expanded rejection classifier."""
from .text_turn import main

if __name__ == "__main__":
    main(int8=True, refusals=True)
