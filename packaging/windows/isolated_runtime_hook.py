# Embedded only in the 008A test build, never the ordinary Worker build.
import sys
sys._air_worker_isolated_build = True
