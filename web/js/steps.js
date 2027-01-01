// Generated from steps.json by tools/build-steps.js. Do not edit.
const STEPS = [
  {
    "step": 1,
    "name": "ถึงต้นทาง",
    "timeField": "S1_Arrive_Time",
    "status": "S1",
    "fields": [
      {
        "field": "S1_Photo_Ticket",
        "label": "ตั๋วเข้า",
        "required": true
      },
      {
        "field": "S1_Photo_Yard",
        "label": "รถที่ลาน",
        "required": true
      },
      {
        "field": "S1_Photo_Temp",
        "label": "อุณหภูมิตู้บรรทุก",
        "required": true
      }
    ]
  },
  {
    "step": 2,
    "name": "โหลดต้นทางเสร็จ",
    "timeField": "S2_Load_Time",
    "status": "S2",
    "fields": [
      {
        "field": "S2_Photo_Cargo",
        "label": "สินค้าในตู้",
        "required": true
      },
      {
        "field": "S2_Photo_Door",
        "label": "ประตูตู้",
        "required": true
      },
      {
        "field": "S2_Photo_Seal",
        "label": "ซีล",
        "required": true
      },
      {
        "field": "S2_Doc_1",
        "label": "เอกสาร 1",
        "required": true
      },
      {
        "field": "S2_Doc_2",
        "label": "เอกสาร 2",
        "required": false
      },
      {
        "field": "S2_Doc_3",
        "label": "เอกสาร 3",
        "required": false
      },
      {
        "field": "S2_Doc_4",
        "label": "เอกสาร 4",
        "required": false
      },
      {
        "field": "S2_Doc_5",
        "label": "เอกสาร 5",
        "required": false
      },
      {
        "field": "S2_Doc_6",
        "label": "เอกสาร 6",
        "required": false
      },
      {
        "field": "S2_Doc_7",
        "label": "เอกสาร 7",
        "required": false
      },
      {
        "field": "S2_Doc_8",
        "label": "เอกสาร 8",
        "required": false
      },
      {
        "field": "S2_Doc_9",
        "label": "เอกสาร 9",
        "required": false
      },
      {
        "field": "S2_Doc_10",
        "label": "เอกสาร 10",
        "required": false
      },
      {
        "field": "S2_Doc_11",
        "label": "เอกสาร 11",
        "required": false
      },
      {
        "field": "S2_Doc_12",
        "label": "เอกสาร 12",
        "required": false
      },
      {
        "field": "S2_Doc_13",
        "label": "เอกสาร 13",
        "required": false
      },
      {
        "field": "S2_Doc_14",
        "label": "เอกสาร 14",
        "required": false
      },
      {
        "field": "S2_Doc_15",
        "label": "เอกสาร 15",
        "required": false
      }
    ]
  },
  {
    "step": 3,
    "name": "ถึงปลายทาง",
    "timeField": "S3_Dest_Time",
    "status": "S3",
    "fields": [
      {
        "field": "S3_Photo_Location",
        "label": "จุดปลายทาง",
        "required": true
      }
    ]
  },
  {
    "step": 4,
    "name": "ลงสินค้าเสร็จ",
    "timeField": "S4_Unload_Time",
    "status": "Done",
    "fields": [
      {
        "field": "S4_Photo_Cargo",
        "label": "ภาพตะกร้าเปล่าท้ายรถ",
        "required": true
      },
      {
        "field": "S4_Doc_1",
        "label": "เอกสารประทับตรา",
        "required": true
      },
      {
        "field": "S4_Doc_2",
        "label": "เอกสาร 2",
        "required": false
      },
      {
        "field": "S4_Doc_3",
        "label": "เอกสาร 3",
        "required": false
      },
      {
        "field": "S4_Doc_4",
        "label": "เอกสาร 4",
        "required": false
      },
      {
        "field": "S4_Doc_5",
        "label": "เอกสาร 5",
        "required": false
      },
      {
        "field": "S4_Doc_6",
        "label": "เอกสาร 6",
        "required": false
      },
      {
        "field": "S4_Doc_7",
        "label": "เอกสาร 7",
        "required": false
      },
      {
        "field": "S4_Doc_8",
        "label": "เอกสาร 8",
        "required": false
      },
      {
        "field": "S4_Doc_9",
        "label": "เอกสาร 9",
        "required": false
      },
      {
        "field": "S4_Doc_10",
        "label": "เอกสาร 10",
        "required": false
      },
      {
        "field": "S4_Doc_11",
        "label": "เอกสาร 11",
        "required": false
      },
      {
        "field": "S4_Doc_12",
        "label": "เอกสาร 12",
        "required": false
      },
      {
        "field": "S4_Doc_13",
        "label": "เอกสาร 13",
        "required": false
      },
      {
        "field": "S4_Doc_14",
        "label": "เอกสาร 14",
        "required": false
      },
      {
        "field": "S4_Doc_15",
        "label": "เอกสาร 15",
        "required": false
      },
      {
        "field": "S4_Photo_Return_1",
        "label": "สินค้าตีกลับ (เคลมคืน)",
        "required": false
      },
      {
        "field": "S4_Photo_Return_2",
        "label": "สินค้าตีกลับ (เคลมคืน) 2",
        "required": false
      },
      {
        "field": "S4_Photo_Return_3",
        "label": "สินค้าตีกลับ (เคลมคืน) 3",
        "required": false
      },
      {
        "field": "S4_Photo_Return_4",
        "label": "สินค้าตีกลับ (เคลมคืน) 4",
        "required": false
      },
      {
        "field": "S4_Photo_Return_5",
        "label": "สินค้าตีกลับ (เคลมคืน) 5",
        "required": false
      }
    ]
  }
];
