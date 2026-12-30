"""Server-only development profile with a second check on civil dates and availability."""
from .text_turn import main

if __name__=="__main__":
    main(int8=True,civil=True)
