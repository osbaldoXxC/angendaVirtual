"""Opt-in local INT8 runtime with additional fictitious literal titles."""
from .text_turn import main

if __name__ == "__main__":
    main(int8=True, quoted=True)
