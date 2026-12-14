"""Server-selected local experiment. The general and date checks remain mandatory."""
from .text_turn import main

if __name__=="__main__":
    main(int8=True,civil=True,short_titles=True)
