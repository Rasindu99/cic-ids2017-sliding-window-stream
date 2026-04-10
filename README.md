# CICIDS Sliding-Window Stream Simulation

This project converts offline CIC-IDS2017 flow data into a **simulated real-time stream** using a **host-based sliding time window**. It is the preprocessing foundation for a future **real-time anomaly classification** pipeline.

## Project goal

The main goal is to transform static CSV flow data into **time-aware, context-enriched samples** that can later be used for:

- anomaly classification
- real-time detection experiments
- online learning

Since a live SDN environment is not currently available, this project uses **offline flow data** and processes it in **timestamp order** to simulate streaming behavior.

## Current implementation

So far, the project can:

- inspect CIC-IDS2017 CSV headers
- inspect timestamps
- sort a CSV dataset by timestamp
- verify sorted order
- process the sorted dataset row by row
- maintain a **sliding time window** for each host
- track recent activity separately for:
  - source host
  - destination host
- group host activity by protocol:
  - TCP
  - UDP
  - Other
- generate one processed record per flow containing:
  - current flow information
  - source-host recent context
  - destination-host recent context
  - protocol/port counts
  - new-port flags
- flatten processed records into model-ready features

## How the streaming simulation works

Although the dataset is stored offline, it is treated as a **simulated stream** by:

1. sorting rows by timestamp
2. processing rows one by one in time order
3. using each row's timestamp as the current time
4. keeping only recent host activity within a fixed sliding window
5. generating one enriched sample per arriving flow

This is a **trace-driven streaming approach**.

## Sliding-window idea

For each current flow:

- the source IP and destination IP are identified
- old flows outside the time window are removed from the source and destination host histories
- the remaining recent flows are summarized
- one processed object is created
- then the current flow is added into host memory for future context

In the current implementation, the test window size is:

- **10 seconds** (`10000 ms`)

