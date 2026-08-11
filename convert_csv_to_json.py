# =====================================================
# GOVIS CSV TO JSON CONVERTER
# =====================================================

import pandas as pd
import json
import os


# Your voter dataset file

INPUT_FILE = "goa_voter_app_TESTDATA_with_leaning.csv"


OUTPUT_FOLDER = "data"


OUTPUT_FILE = "data/voters.json"



# Create data folder

if not os.path.exists(OUTPUT_FOLDER):

    os.makedirs(OUTPUT_FOLDER)



print("Loading Dataset...")


df=pd.read_csv(INPUT_FILE)



print("Columns Found:")

print(df.columns)



# =====================================================
# CLEAN COLUMN NAMES
# =====================================================


df.columns=[

str(c).strip()

for c in df.columns

]



# =====================================================
# ADD REQUIRED COLUMNS
# =====================================================


required_columns={


"Leaning":"Neutral",

"Flag":"No",

"Follow_Up":"No",

"Remarks":"",

"AI_Score":0,

"Priority":"LOW"


}



for col,value in required_columns.items():


    if col not in df.columns:

        df[col]=value



# =====================================================
# CLEAN DATA
# =====================================================


df=df.fillna("")



# Convert everything to string

df=df.astype(str)



# =====================================================
# EXPORT JSON
# =====================================================


records=df.to_dict(

orient="records"

)



with open(

OUTPUT_FILE,

"w",

encoding="utf-8"

) as f:


    json.dump(

    records,

    f,

    indent=4,

    ensure_ascii=False

    )



print("==============================")

print("Conversion Completed")

print("==============================")

print(

f"Created : {OUTPUT_FILE}"

)

print(

f"Total Voters : {len(records)}"

)