"""Explicit development-only INT8 router for literal replies and proposal rejections."""
from .text_turn import main

if __name__ == "__main__":
    main(int8=True, dialogue=True)
